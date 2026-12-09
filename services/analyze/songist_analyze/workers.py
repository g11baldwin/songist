from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor

fast_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="songist-fast")
stems_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="songist-stems")
tab_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="songist-tab")
lyrics_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="songist-lyrics")


def submit_fast(job_id: str, original_path) -> None:
    from .pipeline import run_job

    fast_executor.submit(run_job, job_id, original_path)


def submit_stems(job_id: str) -> None:
    from .modules.stems import clear_skip
    from .pipeline import run_stems_job

    clear_skip(job_id)
    stems_executor.submit(run_stems_job, job_id)


def submit_tab(job_id: str, name: str) -> None:
    from .pipeline import run_stem_tab

    tab_executor.submit(run_stem_tab, job_id, name)


def submit_lyrics(job_id: str) -> None:
    from .pipeline import run_lyrics_job

    lyrics_executor.submit(run_lyrics_job, job_id)


def shutdown_workers() -> None:
    fast_executor.shutdown(wait=False)
    stems_executor.shutdown(wait=False)
    tab_executor.shutdown(wait=False)
    lyrics_executor.shutdown(wait=False)
