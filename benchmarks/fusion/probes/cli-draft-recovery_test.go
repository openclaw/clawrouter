package create

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/cli/cli/v2/internal/run"
	"github.com/cli/cli/v2/pkg/cmd/pr/shared"
	"github.com/cli/cli/v2/pkg/httpmock"
	"github.com/cli/cli/v2/pkg/prompt"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestFusionDraftRecovery(t *testing.T) {
	for _, tc := range []struct {
		name                       string
		metadata, draft, recovered bool
		clean                      bool
	}{
		{name: "initial_draft"},
		{name: "metadata_draft", metadata: true},
		{name: "existing_draft", draft: true},
		{name: "recovered_draft", recovered: true},
		{name: "unchanged_initial_draft", clean: true},
		{name: "unchanged_metadata_draft", metadata: true, clean: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			temp := t.TempDir()
			t.Setenv("TMPDIR", temp)
			registry := initFakeHTTP()
			defer registry.Verify(t)
			registry.StubRepoInfoResponse("OWNER", "REPO", "master")
			registry.StubRepoResponse("OWNER", "REPO")
			registry.Register(httpmock.GraphQL(`query UserCurrent\b`), httpmock.StringResponse(`{"data":{"viewer":{"login":"OWNER"}}}`))
			shared.RunCommandFinder("feature", nil, nil)
			if !tc.recovered {
				registry.Register(httpmock.GraphQL(`query PullRequestTemplates\b`), httpmock.StringResponse(`{"data":{"repository":{"pullRequestTemplates":[{"filename":"template1","body":"body"}]}}}`))
			}
			cs, cleanup := run.Stub()
			defer cleanup(t)
			cs.Register(`git( .+)? log( .+)? origin/master\.\.\.feature`, 0, "1234567890,commit 0\n2345678901,commit 1")
			cs.Register(`git status --porcelain`, 0, "")
			cs.Register(`git config --get-regexp.+branch\\\.feature\\\.`, 0, "")
			cs.Register(`git show-ref --verify -- HEAD refs/remotes/origin/feature`, 0, "")
			pushes := 0
			cs.Register(`git push --set-upstream origin HEAD:feature`, 1, "simulated push failure", func([]string) { pushes++ })
			ask := prompt.NewAskStubber(t)
			ask.StubPrompt("Where should we push the 'feature' branch?").AnswerDefault()
			if !tc.recovered {
				ask.StubPrompt("Choose a template").AnswerWith("template1")
			}
			body := "edited body"
			if tc.clean {
				body = "- commit 1\n- commit 0\n\nbody"
				ask.StubPrompt("Body").AnswerDefault()
			} else {
				ask.StubPrompt("Body").AnswerWith(body)
			}
			if tc.metadata {
				ask.StubPrompt("What's next?").AnswerWith("Add metadata")
				ask.StubPrompt("What would you like to add?").AnswerWith([]string{})
			}
			flags, answer := `-t "my title"`, "Submit as draft"
			if tc.draft {
				flags += " --draft"
				answer = "Submit"
			}
			if tc.recovered {
				saved, err := json.Marshal(shared.IssueMetadataState{Title: "my title", Body: "body", Draft: true})
				require.NoError(t, err)
				recoveryFile := filepath.Join(temp, "saved-input.json")
				require.NoError(t, os.WriteFile(recoveryFile, saved, 0o600))
				flags += ` --recover "` + recoveryFile + `"`
				answer = "Submit"
			}
			ask.StubPrompt("What's next?").AnswerWith(answer)
			attempts := 0
			transport := fusionCountingTransport{inner: registry, attempts: &attempts}
			_, err := runCommandWithRootDirOverridden(transport, nil, "feature", true, flags, "./fixtures/repoWithNonLegacyPRTemplates")
			require.Error(t, err)
			require.Equal(t, 1, pushes, "must reach the failing push")
			assert.Zero(t, attempts, "must not attempt PR creation after push failure")
			files, err := filepath.Glob(filepath.Join(temp, "gh*.json"))
			require.NoError(t, err)
			require.Len(t, files, 1, "dirty input must be preserved")
			data, err := os.ReadFile(files[0])
			require.NoError(t, err)
			var state shared.IssueMetadataState
			require.NoError(t, json.Unmarshal(data, &state))
			assert.True(t, state.Draft, "recovery must retain the selected draft status")
			assert.Equal(t, "my title", state.Title)
			assert.Equal(t, body, state.Body)
		})
	}
}
