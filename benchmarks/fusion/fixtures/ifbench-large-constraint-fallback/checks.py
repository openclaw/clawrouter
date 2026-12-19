"""Approximate explicit English constraints in the archived prompts."""

from collections import Counter
import re


WORD = re.compile(r"[A-Za-z0-9]+(?:['’][A-Za-z0-9]+)*")
KEYWORDS = re.compile(
    r"include keyword (\w+) once in your response, keyword (\w+) twice in your response, "
    r"keyword (\w+) three times in your response, keyword (\w+) five times in your response, "
    r"and keyword (\w+) seven times in your response\."
)


def nested(text, minimum):
    pairs = {")": "(", "]": "[", "}": "{"}
    stack = []
    deepest = 0
    for char in text:
        if char in "([{":
            stack.append(char)
            deepest = max(deepest, len(stack))
        elif char in pairs and (not stack or stack.pop() != pairs[char]):
            return False
    return not stack and deepest >= minimum


def bullet_groups(lines):
    children = None
    for line in lines:
        if re.match(r"^\*\s+\S", line.lstrip()):
            if children == 0:
                return False
            children = 0
        elif re.match(r"^-\s+\S", line.lstrip()) and children is not None:
            children += 1
    return bool(children)


def checks(prompt, answer):
    prompt = prompt.casefold()
    words = [w.casefold().replace("’", "'") for w in WORD.findall(answer)]
    counts = Counter(words)
    lines = [line for line in answer.splitlines() if line.strip()]
    verdicts = {}
    if m := re.search(r"the response must contain between (\d+) and (\d+) words\.", prompt):
        verdicts["word_range"] = int(m[1]) <= len(words) <= int(m[2])
    if m := re.search(r"use at least (\d+) unique words in the response\.", prompt):
        verdicts["unique_words"] = len(counts) >= int(m[1])
    if "no two consecutive words can share the same first letter." in prompt:
        verdicts["consecutive"] = bool(words) and all(a[0] != b[0] for a, b in zip(words, words[1:]))
    if m := re.search(r"the response should not repeat any word more than (\d+) times\.", prompt):
        verdicts["repeats"] = bool(words) and max(counts.values()) <= int(m[1])
    if m := re.search(r"the second word in your response and the second to last word in your response "
                      r"should be the word ([a-z]+)\.", prompt):
        verdicts["position"] = len(words) >= 2 and words[1] == words[-2] == m[1]
    if m := KEYWORDS.search(prompt):
        verdicts["keywords"] = all(counts[word] == n for word, n in zip(m.groups(), (1, 2, 3, 5, 7)))
    if "write each word on a new line." in prompt:
        verdicts["newlines"] = bool(lines) and all(len(WORD.findall(line)) == 1 for line in lines)
    if ("your response must include bullet points denoted by * and at least one "
            "sub-bullet point denoted by - for each bullet point." in prompt):
        verdicts["bullets"] = bullet_groups(lines)
    if "create stairs by incrementally indenting each new line." in prompt:
        indents = [len(line) - len(line.lstrip(" ")) for line in lines]
        verdicts["indent"] = len(lines) >= 2 and all(a < b for a, b in zip(indents, indents[1:]))
    if m := re.search(r"answer with one of the following options: "
                      r"(yes/no/maybe|i know or i don't know|a\), b\), c\), d\))\.", prompt):
        verdicts["options"] = answer.strip().casefold() in re.split(r"/| or |, ", m[1])
    if m := re.search(r"include at least (\d+) single-word palindromes, each at least "
                      r"(\d+) characters long\.", prompt):
        verdicts["palindromes"] = sum(w.isalpha() and len(w) >= int(m[2]) and w == w[::-1]
                                      for w in words) >= int(m[1])
    if m := re.search(r"nest parentheses \(and \[brackets \{and braces\}\]\) at least "
                      r"(\d+) levels deep\.", prompt):
        verdicts["nest"] = nested(answer, int(m[1]))
    return verdicts
