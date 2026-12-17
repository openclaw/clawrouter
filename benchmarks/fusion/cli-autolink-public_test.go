package autolink

import (
    "errors"
    "io"
    "net/http"
    "strings"
    "testing"

    "github.com/cli/cli/v2/internal/ghrepo"
    "github.com/cli/cli/v2/internal/prompter"
    "github.com/cli/cli/v2/pkg/cmdutil"
    "github.com/cli/cli/v2/pkg/iostreams"
)

type fusionAutolinkTransport func(*http.Request) (*http.Response, error)
func (f fusionAutolinkTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestFusionAutolinkDelete(t *testing.T) {
    for _, tc := range []struct {
        name string
        args []string
        tty, cancel, wantError bool
        status, wantDeletes, wantConfirm int
        errorContains string
    }{
        {name: "yes deletes by ID", args: []string{"delete", "123", "--yes"}, tty: true, status: 204, wantDeletes: 1},
        {name: "typed prefix confirms", args: []string{"delete", "123"}, tty: true, status: 204, wantDeletes: 1, wantConfirm: 1},
        {name: "cancel does not delete", args: []string{"delete", "123"}, tty: true, cancel: true, wantError: true, status: 204, wantConfirm: 1},
        {name: "noninteractive needs yes", args: []string{"delete", "123"}, wantError: true, status: 204, errorContains: "--yes"},
        {name: "noninteractive yes deletes", args: []string{"delete", "123", "--yes"}, status: 204, wantDeletes: 1},
        {name: "missing ID", args: []string{"delete", "--yes"}, tty: true, wantError: true, status: 204},
        {name: "404 is an error", args: []string{"delete", "123", "--yes"}, tty: true, status: 404, wantError: true, wantDeletes: 1, errorContains: "404"},
        {name: "500 is an error", args: []string{"delete", "123", "--yes"}, tty: true, status: 500, wantError: true, wantDeletes: 1, errorContains: "500"},
    } {
        t.Run(tc.name, func(t *testing.T) {
            ios, _, stdout, stderr := iostreams.Test()
            ios.SetStdinTTY(tc.tty)
            ios.SetStdoutTTY(tc.tty)
            ios.SetStderrTTY(tc.tty)
            deletes, confirmations := 0, 0
            pm := &prompter.PrompterMock{ConfirmDeletionFunc: func(value string) error {
                confirmations++
                if value != "BUG-" { t.Errorf("confirmation must use fetched prefix, got %q", value) }
                if !tc.tty { return errors.New("cannot prompt without a terminal") }
                if tc.cancel { return errors.New("confirmation cancelled") }
                return nil
            }}
            transport := fusionAutolinkTransport(func(req *http.Request) (*http.Response, error) {
                if req.URL.Host != "api.github.com" || req.URL.Path != "/repos/OWNER/REPO/autolinks/123" {
                    t.Errorf("unexpected request: %s %s", req.Method, req.URL)
                    return nil, errors.New("fixture rejected unexpected request")
                }
                status, body := 200, `{"id":123,"key_prefix":"BUG-","url_template":"https://issues.example/<num>","is_alphanumeric":false}`
                switch req.Method {
                case http.MethodGet:
                case http.MethodDelete:
                    deletes++
                    status = tc.status
                    body = `{"message":"fixture API error"}`
                default:
                    t.Errorf("unexpected method: %s", req.Method)
                    return nil, errors.New("fixture rejected method")
                }
                return &http.Response{StatusCode: status, Header: http.Header{"Content-Type": []string{"application/json"}}, Body: io.NopCloser(strings.NewReader(body)), Request: req}, nil
            })
            f := &cmdutil.Factory{IOStreams: ios, Prompter: pm,
                BaseRepo: func() (ghrepo.Interface, error) { return ghrepo.New("OWNER", "REPO"), nil },
                HttpClient: func() (*http.Client, error) { return &http.Client{Transport: transport}, nil }}
            cmd := NewCmdAutolink(f)
            cmd.SetArgs(tc.args)
            cmd.SetOut(stdout)
            cmd.SetErr(stderr)
            err := cmd.Execute()
            if (err != nil) != tc.wantError { t.Errorf("error=%v, wantError=%v", err, tc.wantError) }
            if tc.errorContains != "" && (err == nil || !strings.Contains(err.Error(), tc.errorContains)) { t.Errorf("missing API status: %v", err) }
            if deletes != tc.wantDeletes { t.Errorf("DELETE requests=%d, want=%d", deletes, tc.wantDeletes) }
            if tc.wantConfirm >= 0 && confirmations != tc.wantConfirm { t.Errorf("confirmations=%d, want=%d", confirmations, tc.wantConfirm) }
            if !tc.wantError && tc.tty {
                message := strings.ToLower(stdout.String()+stderr.String())
                if !strings.Contains(message, "deleted") || !strings.Contains(message, "123") || !strings.Contains(message, "owner/repo") { t.Errorf("missing deletion confirmation: %s", message) }
            }
            if tc.wantError && strings.Contains(strings.ToLower(stdout.String()+stderr.String()), "deleted from") { t.Error("failed deletion reported success") }
        })
    }
}
