"""Server-side group rules. Frontend checks are convenience only.

- Standard groups hold exactly 4 students; never more.
- Members must share a batch when their batches are known.
- One mentor may supervise many groups (no constraint needed).
- Incomplete groups need coordinator exception approval to publish.
"""
from ..core.config import MAX_TEAM_SIZE


def validate_group_size(count: int):
    if count > MAX_TEAM_SIZE:
        raise ValueError(f"Groups are capped at {MAX_TEAM_SIZE} students (got {count})")


def validate_same_batch(profiles) -> None:
    batches = {p.batch for p in profiles if p is not None and getattr(p, "batch", None)}
    if len(batches) > 1:
        raise ValueError(
            f"Group members must belong to the same batch (found: {', '.join(sorted(batches))})"
        )


def validate_member_batch_against_group(member_batch, group_batch) -> None:
    if member_batch and group_batch and member_batch != group_batch:
        raise ValueError(f"Student is in batch {member_batch} but the group is batch {group_batch}")
