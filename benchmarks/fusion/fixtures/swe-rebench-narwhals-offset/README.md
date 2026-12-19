# One date-offset bug across two SQL backends

SWE-rebench instance `narwhals-dev__narwhals-3478` reports a PySpark failure on a literal date. A normal date column worked. This offline replay runs actual Spark and DuckDB queries against the pinned parent and programs from six frontier calls. It checks which patches a public verifier accepts and, optionally, how they perform on the released tests.

## Fresh issue

This was repository 15 in a frozen sequence. GPT-6.3 Astra and DeepSeek V4 Pro saw the same public problem, expression metadata and two-line Spark broadcast method. The operator localized the method from the parent and traceback. Neither writer saw release tests, a reference patch or the other answer. Both had a 256-token output cap. Astra used low reasoning effort and DeepSeek used its non-thinking setting.

The parent raised the reported Spark window error. The native selector chose Astra after checking four public Spark behaviors. Its patch passed all four additional Spark checks. DeepSeek referenced a missing attribute. The released fix test exercised **DuckDB**, outside either writer’s editable scope. Both programs missed the target and preserved all 98 release controls. No second reviewer was triggered because only one original candidate passed the public gate.

## Development comparison

After learning the released target backend, we ported the original example to DuckDB. A scan of the parent found exactly two `broadcast` methods that returned a window partitioned by a constant literal. The replay copies only the lines Astra inserted before Spark’s return into the matching location in DuckDB. The transfer removed the window error. DuckDB then reported an ambiguous addition between a string and a DATE. A DATE column had the same failure. A TIMESTAMP column already worked. A proposed guard-only worker group was canceled before dispatch when its premise about columns proved false.

A second assignment exposed DuckDB's existing date-arithmetic method. Astra and DeepSeek saw the residual error from executing the transferred patch. A separate DeepSeek control received the assignment without that observation. Both DeepSeek responses submitted unchanged code. Astra changed the argument order and explicitly cast the interval. No new writer received the reference or release tests. Each new combination had to pass four public checks on each backend. The selector could not see the remaining four Spark and two DuckDB checks. Native pair recovery accepted the transferred guard plus the Astra arithmetic change.

| Program | Spark / 8 | DuckDB / 6 | Released fix / 1 | Preserved / 98 |
| --- | ---: | ---: | ---: | ---: |
| Parent | 6 | 3 | 0 | 98 |
| Initial Astra and initial selected program | 8 | 3 | 0 | 98 |
| Initial DeepSeek | 2 | 3 | 0 | 98 |
| Initial Astra plus transferred guard | 8 | 3 | 0 | 98 |
| Astra arithmetic fix alone | 6 | 4 | 0 | 98 |
| Initial Astra plus arithmetic fix, without the transferred guard | 8 | 4 | 0 | 98 |
| Initial Astra, transferred guard and Astra arithmetic fix | 8 | 6 | 1 | 98 |
| One Astra writer given the same three edit locations and diagnosis | 8 | 6 | 1 | 98 |

The combined repair costs $0.008504 at catalog rates for its two writers. The scope-matched direct call costs $0.007840 and produces identical source bytes. It receives both diagnoses up front, has one 256-token completion allowance, and needs no earlier model output in its request. The total for all six calls, controls included, is $0.018893. These amounts exclude local test execution. There was no additional prospective solve and no observed advantage from mixing providers. The development case measures the contribution of the three edits and the value of identifying the second backend.

## Reproduce

Use Node 22.16+, Python 3.12, Java 21 and Git. The pinned [Narwhals archive](https://codeload.github.com/narwhals-dev/narwhals/tar.gz/9ba58053305673582706004813777dfb260885fa) is 1,345,005 bytes. Supply an existing copy. Install the packages in `requirements.txt` in an isolated environment. The replay uses a temporary directory, starts Spark with one local worker on loopback and uses an in-memory DuckDB connection.

```sh
python -I -B replay.py /path/to/narwhals.tar.gz
python -I -B replay.py /path/to/narwhals.tar.gz --release-row /path/to/instance.json
```

The optional JSON row comes from the [pinned SWE-rebench dataset](https://huggingface.co/datasets/nebius/SWE-rebench-leaderboard/tree/34d5a58864acf91613740a09ec5d205228dcfa39). This mode checks the test-patch and label digests, applies the released tests, and requires all 99 named outcomes. We ran on macOS with Python 3.12 and Polars 1.38.1. The benchmark install recipe lists Python 3.11, and the reporter listed Polars 1.38.0, whose matching runtime wheel was unavailable to this environment. The archive, materialized source digests, selection decisions and scores are checked in both modes. The fixture does not call a model.
