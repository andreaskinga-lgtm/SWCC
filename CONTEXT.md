# SWCC

Domain language for SWCC's app-wide backup and recovery.

## Language

**Full backup**:
A restorable copy of all years and their managed evidence.
_Avoid_: Portfolio export, annual portfolio

**Restore**:
Replacement of all local years and managed evidence with the state in a full backup. A restore is not a merge.
_Avoid_: Import, merge
