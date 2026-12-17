// Inspect registration-shaped exported APIs without executing project code.
package main

import (
	"encoding/json"
	"fmt"
	"go/ast"
	"go/build"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

func functionNames(path string, source []byte, registrationOnly bool) ([]string, error) {
	file, err := parser.ParseFile(token.NewFileSet(), path, source, 0)
	if err != nil {
		return nil, err
	}
	if file.Name.Name != "handler" {
		return nil, fmt.Errorf("unexpected package")
	}
	names := []string{}
	for _, decl := range file.Decls {
		fn, ok := decl.(*ast.FuncDecl)
		if !ok || fn.Recv != nil {
			continue
		}
		if !registrationOnly {
			names = append(names, fn.Name.Name)
			continue
		}
		if !ast.IsExported(fn.Name.Name) || fn.Type.TypeParams != nil ||
			fn.Type.Results != nil && len(fn.Type.Results.List) != 0 || len(fn.Type.Params.List) != 1 {
			continue
		}
		param := fn.Type.Params.List[0]
		if len(param.Names) > 1 {
			continue
		}
		typ := param.Type
		if variadic, ok := typ.(*ast.Ellipsis); ok {
			typ = variadic.Elt
		}
		if id, ok := typ.(*ast.Ident); ok && id.Name == "string" {
			names = append(names, fn.Name.Name)
		}
	}
	return names, nil
}

func registrations(path string, source []byte) ([]string, error) {
	return functionNames(path, source, true)
}

func inspect(directory string) ([]string, error) {
	return inspectFunctions(directory, true)
}

func inspectFunctions(directory string, registrationOnly bool) ([]string, error) {
	info, err := os.Lstat(directory)
	if err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return nil, fmt.Errorf("invalid source directory")
	}
	entries, err := os.ReadDir(directory)
	if err != nil || len(entries) > 256 {
		return nil, fmt.Errorf("invalid source inventory")
	}
	names := []string{}
	total := 0
	for _, entry := range entries {
		if !strings.HasSuffix(entry.Name(), ".go") || strings.HasSuffix(entry.Name(), "_test.go") {
			continue
		}
		active, err := build.Default.MatchFile(directory, entry.Name())
		if err != nil {
			return nil, err
		}
		if !active {
			continue
		}
		info, err := entry.Info()
		if err != nil || !info.Mode().IsRegular() || info.Size() > 1024*1024 {
			return nil, fmt.Errorf("invalid source file")
		}
		total += int(info.Size())
		if total > 4*1024*1024 {
			return nil, fmt.Errorf("source size limit")
		}
		path := filepath.Join(directory, entry.Name())
		data, err := os.ReadFile(path)
		if err != nil {
			return nil, err
		}
		found, err := functionNames(path, data, registrationOnly)
		if err != nil {
			return nil, err
		}
		names = append(names, found...)
	}
	sort.Strings(names)
	return names, nil
}

func addedRegistrations(original, candidate string) ([]string, error) {
	base, err := inspectFunctions(original, false)
	if err != nil {
		return nil, err
	}
	names, err := inspect(candidate)
	if err != nil {
		return nil, err
	}
	seen := map[string]bool{}
	for _, name := range base {
		seen[name] = true
	}
	added := []string{}
	for _, name := range names {
		if !seen[name] {
			added = append(added, name)
		}
	}
	return added, nil
}

func main() {
	if len(os.Args) != 3 {
		fmt.Fprintln(os.Stderr, "expected original and candidate source directories")
		os.Exit(1)
	}
	names, err := addedRegistrations(os.Args[1], os.Args[2])
	if err != nil {
		fmt.Fprintln(os.Stderr, "source API inspection failed")
		os.Exit(1)
	}
	if err := json.NewEncoder(os.Stdout).Encode(names); err != nil {
		os.Exit(1)
	}
}
