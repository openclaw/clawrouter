package create

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"regexp"
	"testing"

	"github.com/AlecAivazis/survey/v2"
	"github.com/cli/cli/v2/internal/run"
	"github.com/cli/cli/v2/pkg/cmd/pr/shared"
	"github.com/cli/cli/v2/pkg/cmdutil"
	"github.com/cli/cli/v2/pkg/httpmock"
	"github.com/cli/cli/v2/pkg/prompt"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type fusionCountingTransport struct {
	inner    http.RoundTripper
	attempts *int
}

func (transport fusionCountingTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	if request.Body != nil {
		data, err := io.ReadAll(request.Body)
		if err != nil {
			return nil, err
		}
		request.Body = io.NopCloser(bytes.NewReader(data))
		var payload struct {
			Query string `json:"query"`
		}
		if json.Unmarshal(data, &payload) == nil && regexp.MustCompile(`\bmutation\b|\bcreatePullRequest\b`).MatchString(payload.Query) {
			(*transport.attempts)++
		}
	}
	return transport.inner.RoundTrip(request)
}

func TestFusionInteractiveDraft(t *testing.T) {
	for _, tc := range []struct {
		name          string
		afterMetadata bool
		draftFlag     bool
		answer        string
		wantDraft     bool
		cancel        bool
	}{
		{name: "initial_draft", answer: "Submit as draft", wantDraft: true},
		{name: "metadata_draft", afterMetadata: true, answer: "Submit as draft", wantDraft: true},
		{name: "normal_submit", answer: "Submit"},
		{name: "metadata_normal", afterMetadata: true, answer: "Submit"},
		{name: "existing_draft", draftFlag: true, answer: "Submit", wantDraft: true},
		{name: "metadata_existing_draft", afterMetadata: true, draftFlag: true, answer: "Submit", wantDraft: true},
		{name: "cancel", answer: "Cancel", cancel: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			http := initFakeHTTP()
			defer http.Verify(t)
			http.StubRepoInfoResponse("OWNER", "REPO", "master")
			shared.RunCommandFinder("feature", nil, nil)
			http.Register(httpmock.GraphQL(`query PullRequestTemplates\b`), httpmock.StringResponse(`
				{"data":{"repository":{"pullRequestTemplates":[{"filename":"template1","body":"body"}]}}}`))
			mutations := 0
			if !tc.cancel {
				http.Register(httpmock.GraphQL(`mutation PullRequestCreate\b`), httpmock.GraphQLMutation(`
					{"data":{"createPullRequest":{"pullRequest":{"URL":"https://github.com/OWNER/REPO/pull/12"}}}}`,
					func(input map[string]interface{}) {
						mutations++
						assert.Equal(t, tc.wantDraft, input["draft"])
						assert.Equal(t, "my title", input["title"])
					}))
			}
			cs, cleanup := run.Stub()
			defer cleanup(t)
			cs.Register(`git( .+)? log( .+)? origin/master\.\.\.feature`, 0, "1234567890,commit 0\n2345678901,commit 1")
			cs.Register(`git status --porcelain`, 0, "")
			ask := prompt.NewAskStubber(t)
			ask.StubPrompt("Choose a template").AnswerWith("template1")
			ask.StubPrompt("Body").AnswerDefault()
			if tc.afterMetadata {
				ask.StubPrompt("What's next?").AnswerWith("Add metadata")
				ask.StubPrompt("What would you like to add?").AnswerWith([]string{})
			}
			ask.StubPrompt("What's next?").AnswerWith(tc.answer)
			delegate := prompt.SurveyAsk
			defer func() { prompt.SurveyAsk = delegate }()
			confirmations := 0
			prompt.SurveyAsk = func(qs []*survey.Question, response interface{}, opts ...survey.AskOpt) error {
				for _, question := range qs {
					selection, ok := question.Prompt.(*survey.Select)
					if !ok || selection.Message != "What's next?" {
						continue
					}
					expected := []string{"Submit", "Continue in browser", "Cancel"}
					if confirmations == 0 {
						expected = append(expected, "Add metadata")
					}
					if !tc.draftFlag {
						expected = append(expected, "Submit as draft")
					}
					assert.ElementsMatch(t, expected, selection.Options)
					confirmations++
				}
				return delegate(qs, response, opts...)
			}
			flags := `-t "my title" -H feature`
			if tc.draftFlag {
				flags += " --draft"
			}
			attempts := 0
			transport := fusionCountingTransport{inner: http, attempts: &attempts}
			output, err := runCommandWithRootDirOverridden(transport, nil, "feature", true, flags, "./fixtures/repoWithNonLegacyPRTemplates")
			if tc.cancel {
				require.ErrorIs(t, err, cmdutil.CancelError)
				assert.Equal(t, 0, mutations)
				assert.Equal(t, 0, attempts)
			} else {
				require.NoError(t, err)
				assert.Equal(t, 1, mutations)
				assert.Equal(t, 1, attempts)
				assert.Equal(t, "https://github.com/OWNER/REPO/pull/12\n", output.String())
			}
			wantConfirmations := 1
			if tc.afterMetadata {
				wantConfirmations++
			}
			assert.Equal(t, wantConfirmations, confirmations)
		})
	}
}
