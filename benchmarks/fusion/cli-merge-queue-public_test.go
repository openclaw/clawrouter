package merge

import (
    "bytes"
    "encoding/json"
    "errors"
    "io"
    "net/http"
    "os/exec"
    "path/filepath"
    "regexp"
    "strings"
    "testing"

    "github.com/cli/cli/v2/api"
    "github.com/cli/cli/v2/internal/run"
    "github.com/cli/cli/v2/pkg/cmd/pr/shared"
)

type fusionCommand struct { err error }
func (c fusionCommand) Run() error { return c.err }
func (c fusionCommand) Output() ([]byte, error) { return nil, c.err }
func fusionReadOnlyQuery(query string) bool {
    // Unknown operations fail closed; comments cannot hide a mutation.
    lines := strings.Split(query, "\n")
    for i, line := range lines {
        if j := strings.IndexByte(line, '#'); j >= 0 { lines[i] = line[:j] }
    }
    query = strings.TrimSpace(strings.Join(lines, "\n"))
    return regexp.MustCompile(`^(query(?:\s|[({])|\{)`).MatchString(query) &&
        !regexp.MustCompile(`\bmutation\b`).MatchString(query) &&
        strings.Contains(query, "{") && strings.HasSuffix(query, "}") &&
        strings.Count(query, "{") == strings.Count(query, "}")
}

type fusionRoundTripper func(*http.Request) (*http.Response, error)
func (f fusionRoundTripper) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestFusionQueueDelete(t *testing.T) {
    for _, state := range []string{"CLEAN", "BLOCKED"} {
        for _, flag := range []string{"-d", "--delete-branch", "--delete-branch=true"} {
            t.Run(state+"/"+flag, func(t *testing.T) {
                registry := initFakeHTTP()
                defer registry.Verify(t)
                shared.RunCommandFinder("1", &api.PullRequest{
                    ID: "FUSION-PR", Number: 1, State: "OPEN", Title: "queue deletion fixture",
                    MergeStateStatus: state, IsMergeQueueEnabled: true,
                    HeadRefName: "topic", BaseRefName: "main",
                }, baseRepo("OWNER", "REPO", "main"))
                original := run.PrepareCmd
                t.Cleanup(func() { run.PrepareCmd = original })
                run.PrepareCmd = func(cmd *exec.Cmd) run.Runnable {
                    if filepath.Base(cmd.Args[0]) == "git" && strings.Join(cmd.Args[1:], " ") == "rev-parse --verify refs/heads/topic" {
                        return fusionCommand{}
                    }
                    t.Errorf("unexpected external command: %v", cmd.Args)
                    return fusionCommand{errors.New("fixture refused external command")}
                }
                mutationAttempts := 0
                transport := fusionRoundTripper(func(req *http.Request) (*http.Response, error) {
                    var payload []byte
                    if req.Body != nil { payload, _ = io.ReadAll(req.Body) }
                    req.Body = io.NopCloser(bytes.NewReader(payload))
                    var body struct { Query string `json:"query"` }
                    decodeErr := json.Unmarshal(payload, &body)
                    if req.Method == "DELETE" || req.Method == "PATCH" || req.Method == "PUT" ||
                        (req.Method == "POST" && (decodeErr != nil || !strings.HasSuffix(req.URL.Path, "/graphql") || !fusionReadOnlyQuery(body.Query))) {
                        mutationAttempts++
                    }
                    return registry.RoundTrip(req)
                })
                _, err := runCommand(transport, nil, "topic", true, "pr merge 1 "+flag)
                if mutationAttempts != 0 { t.Errorf("attempted %d mutations before rejection", mutationAttempts) }
                if err == nil {
                    t.Fatal("merge queue with branch deletion must fail before mutation")
                }
                text := strings.ToLower(err.Error())
                if !strings.Contains(text, "delete-branch") || !strings.Contains(text, "merge queue") {
                    t.Errorf("expected actionable queue/delete-branch rejection, got: %v", err)
                }
            })
        }
    }
}
