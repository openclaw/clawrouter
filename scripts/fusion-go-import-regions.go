package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"io"
	"os"
)

type source struct {
	Path    string `json:"path"`
	Content string `json:"content"`
}
type span struct {
	Start int `json:"start"`
	End   int `json:"end"`
}
type inspection struct {
	Path         string `json:"path"`
	SHA256       string `json:"sha256"`
	Declarations []span `json:"declarations"`
}

func main() {
	if err := inspect(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
func inspect() error {
	input := struct {
		Files []source `json:"files"`
	}{}
	raw, err := io.ReadAll(io.LimitReader(os.Stdin, 4*1024*1024+1))
	if err != nil || len(raw) > 4*1024*1024 {
		return fmt.Errorf("invalid input size")
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&input); err != nil {
		return err
	}
	if err := decoder.Decode(new(any)); err != io.EOF {
		return fmt.Errorf("unexpected trailing input")
	}
	if len(input.Files) < 1 || len(input.Files) > 8 {
		return fmt.Errorf("invalid file count")
	}
	out := make([]inspection, 0, len(input.Files))
	seen := map[string]bool{}
	for _, file := range input.Files {
		if seen[file.Path] || len(file.Content) > 1024*1024 {
			return fmt.Errorf("invalid file")
		}
		seen[file.Path] = true
		set := token.NewFileSet()
		parsed, err := parser.ParseFile(set, file.Path, file.Content, parser.ImportsOnly)
		if err != nil {
			return err
		}
		digest := sha256.Sum256([]byte(file.Content))
		item := inspection{Path: file.Path, SHA256: hex.EncodeToString(digest[:]), Declarations: []span{}}
		for _, declaration := range parsed.Decls {
			if declaration, ok := declaration.(*ast.GenDecl); ok && declaration.Tok == token.IMPORT {
				item.Declarations = append(item.Declarations, span{set.Position(declaration.Pos()).Offset, set.Position(declaration.End()).Offset})
			}
		}
		out = append(out, item)
	}
	return json.NewEncoder(os.Stdout).Encode(out)
}
