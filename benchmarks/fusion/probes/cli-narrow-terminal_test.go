package utils

import (
	"bytes"
	"fmt"
	"strings"
	"testing"
)

func TestFusionNarrowTerminal(t *testing.T) {
	for _, width := range []int{1, 2, 3, 5, 10, 20, 80} {
		t.Run(fmt.Sprintf("width_%d", width), func(t *testing.T) {
			defer func() {
				if recovered := recover(); recovered != nil {
					t.Errorf("render panicked: %v", recovered)
				}
			}()
			var out bytes.Buffer
			table := &ttyTablePrinter{out: &out, maxWidth: width}
			table.AddField("1234567", nil, nil)
			table.AddField("A pull request with a long title", nil, nil)
			table.AddField("feature/topic", nil, nil)
			table.EndRow()
			if err := table.Render(); err != nil {
				t.Fatal(err)
			}
		})
	}
	t.Run("wide_preserves_content", func(t *testing.T) {
		var out bytes.Buffer
		table := &ttyTablePrinter{out: &out, maxWidth: 120}
		for _, field := range []string{"12", "Short title", "feature"} {
			table.AddField(field, nil, nil)
		}
		table.EndRow()
		if err := table.Render(); err != nil {
			t.Fatal(err)
		}
		for _, field := range []string{"12", "Short title", "feature"} {
			if !strings.Contains(out.String(), field) {
				t.Fatalf("lost field %q: %q", field, out.String())
			}
		}
	})
}
