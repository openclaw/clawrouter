package command

import (
	"net/url"
	"os/exec"
	"strings"
	"testing"

	"github.com/cli/cli/internal/run"
	"github.com/cli/cli/pkg/httpmock"
	"github.com/cli/cli/test"
)

func TestFusionWebLists(t *testing.T) {
	for _, command := range []string{"issue", "pr"} {
		for _, flag := range []string{"-w", "--web"} {
			for _, repository := range []string{"OWNER/REPO", "OTHER/PROJECT"} {
				t.Run(command+"/"+flag+"/"+repository, func(t *testing.T) {
					initBlankContext("", "OWNER/REPO", "master")
					http := initFakeHTTP()
					parts := strings.Split(repository, "/")
					http.StubRepoResponse(parts[0], parts[1])
					http.Register(httpmock.GraphQL(`query IssueList\b`), httpmock.StringResponse(`{"data":{"repository":{"hasIssuesEnabled":true,"issues":{"nodes":[],"totalCount":0}}}}`))
					http.Register(httpmock.GraphQL(`query PullRequestList\b`), httpmock.StringResponse(`{"data":{"repository":{"pullRequests":{"nodes":[],"totalCount":0}}}}`))
					var urls []string
					restore := run.SetPrepareCmd(func(cmd *exec.Cmd) run.Runnable {
						urls = append(urls, cmd.Args[len(cmd.Args)-1])
						return &test.OutputStub{}
					})
					defer restore()
					args := command + " list " + flag
					if repository != "OWNER/REPO" {
						args += " -R " + repository
					}
					if _, err := RunCommand(args); err != nil {
						t.Fatalf("web list failed: %v", err)
					}
					if len(urls) != 1 {
						t.Fatalf("expected one browser request, got %q", urls)
					}
					parsed, err := url.Parse(urls[0])
					if err != nil {
						t.Fatal(err)
					}
					listPath := "/issues"
					if command == "pr" {
						listPath = "/pulls"
					}
					if parsed.Scheme != "https" || parsed.Host != "github.com" || strings.TrimSuffix(parsed.Path, "/") != "/"+repository+listPath {
						t.Fatalf("wrong browser URL: %q", urls[0])
					}
				})
			}
		}
	}
}

func TestFusionWebListBrowserFailure(t *testing.T) {
	for _, command := range []string{"issue", "pr"} {
		t.Run(command, func(t *testing.T) {
			initBlankContext("", "OWNER/REPO", "master")
			http := initFakeHTTP()
			http.StubRepoResponse("OWNER", "REPO")
			http.Register(httpmock.GraphQL(`query IssueList\b`), httpmock.StringResponse(`{"data":{"repository":{"hasIssuesEnabled":true,"issues":{"nodes":[],"totalCount":0}}}}`))
			http.Register(httpmock.GraphQL(`query PullRequestList\b`), httpmock.StringResponse(`{"data":{"repository":{"pullRequests":{"nodes":[],"totalCount":0}}}}`))
			restore := run.SetPrepareCmd(func(cmd *exec.Cmd) run.Runnable {
				return errorStub{message: "browser unavailable"}
			})
			defer restore()
			if _, err := RunCommand(command + " list -w"); err == nil || !strings.Contains(err.Error(), "browser unavailable") {
				t.Fatalf("browser failure was not returned: %v", err)
			}
		})
	}
}
