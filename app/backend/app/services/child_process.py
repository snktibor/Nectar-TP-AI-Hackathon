"""Run work that must not happen inside the server process."""

from __future__ import annotations

import os
import subprocess
import sys

from app.core.settings import BACKEND_ROOT

_SECRET_NAME_PARTS = ("KEY", "TOKEN", "SECRET", "PASSWORD")


def run_worker(module: str, *arguments: str, timeout: float, stdin: bytes = b"") -> bytes:
    """Run a Python module of this project and return its output.

    Raises ``subprocess.TimeoutExpired`` after killing the process, and
    ``subprocess.CalledProcessError`` when it fails.
    """
    # The interpreter runs without a shell, with arguments that the callers have validated.
    return subprocess.run(  # noqa: S603
        [sys.executable, "-m", module, *arguments],
        input=stdin,
        capture_output=True,
        cwd=BACKEND_ROOT,
        env=_environment_without_secrets(),
        timeout=timeout,
        check=True,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    ).stdout


def _environment_without_secrets() -> dict[str, str]:
    """The workers need no credentials, so they do not get any."""
    return {
        name: value
        for name, value in os.environ.items()
        if not any(part in name.upper() for part in _SECRET_NAME_PARTS)
    }
