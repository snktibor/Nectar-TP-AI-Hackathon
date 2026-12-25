"""Child process of ``isolated_parser``: document on stdin, JSON on stdout.

    python -m app.services.parse_worker <extension>

Import as little as possible here, because every upload pays for it.
"""

from __future__ import annotations

import json
import sys

from app.services.document_parser import parse_document

_MEMORY_LIMIT_BYTES = 2 * 1024**3


def _limit_memory() -> None:
    """Cap the address space where the platform supports it (not on Windows)."""
    if sys.platform != "win32":
        import resource

        resource.setrlimit(resource.RLIMIT_AS, (_MEMORY_LIMIT_BYTES, _MEMORY_LIMIT_BYTES))


def main() -> None:
    _limit_memory()
    parsed = parse_document(f"upload{sys.argv[1]}", sys.stdin.buffer.read())
    pages = [(page.page_number, page.text) for page in parsed.pages]
    # The default ASCII-only JSON does not depend on the encoding of stdout.
    sys.stdout.write(json.dumps({"pages": pages, "error": parsed.error}))


if __name__ == "__main__":
    main()
