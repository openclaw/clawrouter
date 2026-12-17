package create

import (
	"github.com/AlecAivazis/survey/v2"
	"github.com/cli/cli/v2/pkg/httpmock"
	"github.com/cli/cli/v2/pkg/prompt"
	"github.com/stretchr/testify/assert"
	"testing"
)

func TestFusionIssueMenuPreserved(t *testing.T) {
	http := &httpmock.Registry{}
	defer http.Verify(t)

	http.Register(
		httpmock.GraphQL(`query RepositoryInfo\b`),
		httpmock.StringResponse(`
			{ "data": { "repository": {
				"id": "REPOID",
				"hasIssuesEnabled": true, "viewerPermission": "WRITE"
			} } }`),
	)
	http.Register(
		httpmock.GraphQL(`query IssueTemplates\b`),
		httpmock.StringResponse(`
			{ "data": { "repository": { "issueTemplates": [
				{ "name": "Bug report",
				  "body": "Does not work :((" },
				{ "name": "Submit a request",
				  "body": "I have a suggestion for an enhancement" }
			] } } }`),
	)
	http.Register(
		httpmock.GraphQL(`mutation IssueCreate\b`),
		httpmock.GraphQLMutation(`
			{ "data": { "createIssue": { "issue": {
				"URL": "https://github.com/OWNER/REPO/issues/12"
			} } } }`,
			func(inputs map[string]interface{}) {
				assert.Equal(t, inputs["repositoryId"], "REPOID")
				assert.Equal(t, inputs["title"], "hello")
				assert.Equal(t, inputs["body"], "I have a suggestion for an enhancement")
			}),
	)

	as := prompt.NewAskStubber(t)
	delegate := prompt.SurveyAsk
	defer func() { prompt.SurveyAsk = delegate }()
	seen := false
	prompt.SurveyAsk = func(qs []*survey.Question, response interface{}, opts ...survey.AskOpt) error {
		for _, question := range qs {
			selection, ok := question.Prompt.(*survey.Select)
			if ok && selection.Message == "What's next?" {
				seen = true
				assert.ElementsMatch(t, []string{"Submit", "Continue in browser", "Add metadata", "Cancel"}, selection.Options)
			}
		}
		return delegate(qs, response, opts...)
	}
	defer func() { assert.True(t, seen) }()

	as.StubPrompt("Choose a template").AnswerWith("Submit a request")
	as.StubPrompt("Body").AnswerDefault()
	as.StubPrompt("What's next?").AnswerWith("Submit")

	output, err := runCommandWithRootDirOverridden(http, true, `-t hello`, "./fixtures/repoWithNonLegacyIssueTemplates")
	if err != nil {
		t.Errorf("error running command `issue create`: %v", err)
	}

	assert.Equal(t, "https://github.com/OWNER/REPO/issues/12\n", output.String())
	assert.Equal(t, "", output.BrowsedURL)
}
