# Composing two frontier repairs on pyfakefs

The original GPT-6.3 Astra patch fixed directly retained OS and path handles. Three other adapters still failed after the caller released its filesystem. Two new writers each received the same 33 numbered lines from those adapters, the same observed failures and an 850-token output allowance. Each saw the original source. The investigator selected those lines after studying the adjacent failures and which upstream edit locations earlier windows exposed. The writers received the lead’s failure symptoms and parent source. Neither saw a candidate patch or upstream solution. We accepted complete JSON edits inside the supplied ranges. Both replies parsed as plain JSON.

| Program | OS and path | Adjacent adapters | Two-store lifetimes | Released targets on macOS |
| --- | ---: | ---: | ---: | ---: |
| Parent | 8/16 | 4/8 | 6/15 | 1/28 |
| Original Astra lead | 16/16 | 5/8 | 6/15 | 28/28 |
| New Astra worker | 8/16 | 7/8 | 15/15 | 28/28 |
| New DeepSeek V4 Pro worker | 8/16 | 0/8 | 6/15 | 8/28 |
| Lead + Astra worker | 16/16 | 8/8 | 15/15 | 28/28 |
| Lead + DeepSeek worker | 16/16 | 0/8 | 6/15 | 8/28 |

The new workers touched three files disjoint from the lead's path adapter. We applied each worker patch to the parent and to the lead. A join qualified when it kept every passing lead observation and fixed at least one adjacent failure. The Astra join recovered all three missing operations. DeepSeek emitted consecutive property decorators in each adapter. Its join lost previously working operations even when the caller retained the filesystem.

The 15 additional observations exercise two live stores, release of one handle, operation of the survivor, and collection after final release. They were specified before either new response. All six programs also passed 12 existing interleaved path checks. The 28 release targets come from a single upstream test module. A release pass by itself did not distinguish the two Astra components from their join.

This development case was chosen after the adjacent failures were known. Both families got one draw, with Astra at low effort and DeepSeek in non-thinking mode. Their new calls cost an estimated $0.011560 and $0.002660 respectively at catalog tariffs. The lead came from the earlier experiment. This result measures complementary source assignments on one repository. There was no extra full-issue solve on the original twelve-repository benchmark.

## Replay

Use Node 22.16+, Python 3.12 and Git with the [pinned upstream archive](https://codeload.github.com/pytest-dev/pyfakefs/tar.gz/50579559c7957f5350a5d2408e2827b355e1017c). Pass an existing copy to the command below. It verifies the archive digest, applies each patch combination in a temporary directory, executes 51 consumer observations per program and recomputes the acceptance decision. The release-grade column was measured separately using the [original fixture's grading procedure](../README.md).

```sh
python3 -B replay.py /path/to/pyfakefs-source.tar.gz
```

The replay also applies the original edit spans and compares both native pair-order policies over all six roster permutations at limits of four and six checks. The verifier looks up executed probe results by the complete materialized program digest. An unmeasured program fails the replay.
