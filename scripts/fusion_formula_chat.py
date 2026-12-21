"""Single Chat Completions proposal for the value-only formula recovery CLI."""

import http.client
import ipaddress
import json
import os
from pathlib import Path
from urllib.parse import urlsplit

from fusion_formula_recovery import checked_examples, recover_with_model

SYSTEM_PROMPT = Path(__file__).with_name("fusion_formula_prompt.txt")
MAX_RESPONSE_BYTES = 256 * 1024


def _endpoint(base_url):
    url = urlsplit(base_url)
    if (
        url.scheme not in ("http", "https")
        or not url.hostname
        or url.username is not None
        or url.password is not None
        or url.query
        or url.fragment
    ):
        raise ValueError(
            "Use an HTTP(S) API base URL without credentials, query or fragment"
        )
    # Accessing port validates malformed and out-of-range explicit ports.
    return (
        url.scheme,
        url.hostname,
        url.port,
        url.path.rstrip("/") + "/chat/completions",
    )


def _headers(key_env, scheme, host):
    headers = {"Content-Type": "application/json"}
    if key_env is not None:
        try:
            loopback = ipaddress.ip_address(host).is_loopback
        except ValueError:
            loopback = host.lower() == "localhost"
        if scheme != "https" and not loopback:
            raise ValueError("Use HTTPS for authenticated remote requests")
        key = os.environ.get(key_env)
        if not key or not key.isascii() or any(not 33 <= ord(c) <= 126 for c in key):
            raise ValueError(
                "The selected API key environment variable is empty or invalid"
            )
        headers["Authorization"] = "Bearer " + key
    return headers


def _post(endpoint, key_env, body):
    scheme, host, port, path = endpoint
    headers = _headers(key_env, scheme, host)
    transport = (
        http.client.HTTPSConnection if scheme == "https" else http.client.HTTPConnection
    )
    conn = transport(host, port, timeout=120)
    try:
        conn.request("POST", path, body=body, headers=headers)
        response = conn.getresponse()
        if response.status != 200:
            raise ValueError(f"Formula provider returned HTTP {response.status}")
        raw = response.read(MAX_RESPONSE_BYTES + 1)
    except (OSError, http.client.HTTPException, UnicodeError):
        raise ValueError("Could not complete the formula provider request") from None
    finally:
        conn.close()
    if len(raw) > MAX_RESPONSE_BYTES:
        raise ValueError("Formula provider response exceeded the size limit")
    try:
        return json.loads(raw)
    except (UnicodeError, ValueError):
        raise ValueError("Formula provider returned invalid JSON") from None


def _decode(reply):
    if not isinstance(reply, dict):
        raise TypeError("Invalid Chat Completions response")
    if reply.get("error") is not None:
        raise ValueError("Formula provider reported a completion error")
    choices = reply.get("choices")
    if (
        not isinstance(choices, list)
        or len(choices) != 1
        or not isinstance(choices[0], dict)
    ):
        raise ValueError("Expected one Chat Completions choice")
    choice = choices[0]
    if choice.get("error") is not None:
        raise ValueError("Formula provider reported a completion error")
    message = choice.get("message")
    if not isinstance(message, dict) or message.get("role") != "assistant":
        raise ValueError("Expected an assistant message")
    usage = reply.get("usage")
    keys = ("prompt_tokens", "completion_tokens")
    counts = None
    if isinstance(usage, dict) and all(
        type(usage.get(k)) is int and usage[k] >= 0 for k in keys
    ):
        counts = {k: usage[k] for k in keys}
    if (
        choice.get("finish_reason") != "stop"
        or message.get("refusal")
        or message.get("tool_calls")
        or message.get("function_call")
        or not isinstance(message.get("content"), str)
    ):
        return None, counts
    try:
        payload = json.loads(message["content"])
    except ValueError:
        return None, counts
    if (
        isinstance(payload, dict)
        and set(payload) == {"formula"}
        and isinstance(payload["formula"], str)
    ):
        return payload["formula"], counts
    return None, counts


def recover_with_chat(examples, *, model, base_url, api_key_env=None):
    endpoint = _endpoint(base_url)
    if not isinstance(model, str) or not model.strip():
        raise ValueError("Supply a nonempty provider model ID")
    usage = None

    def propose():
        nonlocal usage
        # Normalize validated numeric inputs to decimal strings for lossless transport.
        rows = checked_examples(examples)
        packet = {
            "examples": [
                {
                    "fields": {k: str(v) for k, v in r["fields"].items()},
                    "value": str(r["value"]),
                }
                for r in rows
            ]
        }
        schema = {
            "type": "object",
            "properties": {"formula": {"type": "string"}},
            "required": ["formula"],
            "additionalProperties": False,
        }
        body = {
            "model": model,
            "stream": False,
            "temperature": 0.4,
            "seed": 20261221,
            "max_completion_tokens": 96,
            "messages": [
                {"role": "system", "content": SYSTEM_PROMPT.read_text().rstrip()},
                {"role": "user", "content": json.dumps(packet, separators=(",", ":"))},
            ],
            "response_format": {
                "type": "json_schema",
                "json_schema": {
                    "name": "formula_recovery",
                    "strict": True,
                    "schema": schema,
                },
            },
        }
        formula, usage = _decode(
            _post(endpoint, api_key_env, json.dumps(body).encode())
        )
        return formula

    result = recover_with_model(examples, propose, fit_constants=True)
    if usage is not None:
        result["usage"] = usage
    return result
