# Inventory

Tracks the stock of a small store and the people who work with it.

## Language

**Employee**:
A person who works at the warehouse and signs in to the system. Every employee has exactly one role.
_Avoid_: User, account, worker

**Administrator**:
The role of an employee who manages other employees, in addition to everything a storekeeper may do.
_Avoid_: Manager, superuser, owner

**Storekeeper**:
The role of an employee who works with the stock and does not manage employees.
_Avoid_: Warehouse worker, clerk

**Deactivated employee**:
An employee who may no longer sign in but whose record is kept, usually because they left. An administrator can activate them again.
_Avoid_: Deleted employee, blocked employee

**Session**:
The period after an employee signs in during which the system recognizes them. It ends 12 hours after sign-in at the latest, and an employee can have several at once.
_Avoid_: Login, connection
