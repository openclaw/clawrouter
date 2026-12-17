package main

import (
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func TestRegistrationShapes(t *testing.T) {
	data := []byte(`package handler
// func Fake(string) {}
var text = "func AlsoFake(string) {}"
func Exported(string) {}
func Variadic(...string) {}
func Pair(a, b string) {}
func Result(string) bool { return false }
func (x Receiver) Method(string) {}
func Generic[T any](string) {}
func lower(string) {}
func Alias(CustomString) {}
`)
	names, err := registrations("example.go", data)
	if err != nil || !reflect.DeepEqual(names, []string{"Exported", "Variadic"}) {
		t.Fatalf("registrations = %v, error %v", names, err)
	}
}

func TestOnlyNewActiveNonTestFunctions(t *testing.T) {
	base, candidate := t.TempDir(), t.TempDir()
	write := func(dir, name, data string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(dir, name), []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write(base, "old.go", "package handler\nfunc Existing(string) {}\nfunc Changed(int) {}")
	write(candidate, "old.go", "package handler\nfunc Existing(string) {}\nfunc Changed(string) {}")
	write(candidate, "new.go", "package handler\nfunc Added(name string) {}")
	write(candidate, "hidden_test.go", "package handler\nfunc Hidden(string) {}")
	write(candidate, "inactive.go", "//go:build ignore\n\npackage handler\nfunc Inactive(string) {}")
	names, err := addedRegistrations(base, candidate)
	if err != nil || !reflect.DeepEqual(names, []string{"Added"}) {
		t.Fatalf("new APIs = %v, error %v", names, err)
	}
}

func TestRejectsSymlinkAndMalformedPackage(t *testing.T) {
	if _, err := registrations("wrong.go", []byte("package unrelated\nfunc Added(string) {}")); err == nil {
		t.Fatal("wrong package accepted")
	}
	if _, err := registrations("broken.go", []byte("package handler\nfunc Added(")); err == nil {
		t.Fatal("broken source accepted")
	}
	dir := t.TempDir()
	if err := os.Symlink(filepath.Join(dir, "missing"), filepath.Join(dir, "link.go")); err != nil {
		t.Fatal(err)
	}
	if _, err := inspect(dir); err == nil {
		t.Fatal("symlink accepted")
	}
}
