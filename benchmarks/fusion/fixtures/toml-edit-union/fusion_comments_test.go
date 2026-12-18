package toml_test
import ("testing"; "github.com/pelletier/go-toml/v2")
func TestFusionCommentedMultilineString(t *testing.T) {
 v:=struct{S string `toml:"s,commented,multiline"`}{S:"line1\nline2"}
 out,err:=toml.Marshal(v);if err!=nil{t.Fatal(err)}
 want:="# s = \"\"\"\n# line1\n# line2\"\"\"\n"
 if string(out)!=want{t.Errorf("got %q, want %q",out,want)}
 var back map[string]interface{};if err:=toml.Unmarshal(out,&back);err!=nil{t.Fatal(err)}
 if len(back)!=0{t.Errorf("commented value remained active: %v",back)}
}
