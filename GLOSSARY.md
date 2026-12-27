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

**Product**:
A kind of goods that the store keeps in its single warehouse and counts in one unit.
_Avoid_: Item, article, good

**SKU**:
The code that the store assigns to a product to identify it. No two products share one, and letter case does not matter.
_Avoid_: Article number, product code, barcode

**Unit**:
The measure in which a product is counted, such as pieces or grams. Quantities are always whole numbers of it.
_Avoid_: Measure, UOM

**Movement**:
A permanent record that a quantity of one product entered or left the warehouse, and of the employee who recorded it. It is either a receipt or a withdrawal.
_Avoid_: Transaction, operation, stock change

**Receipt**:
A movement that brings a product into the warehouse.
_Avoid_: Delivery, arrival, income

**Withdrawal**:
A movement that takes a product out of the warehouse for any reason, such as a sale, damage or loss.
_Avoid_: Write-off, issue, expense

**History**:
All movements of one product, newest first. It explains the stock level and is empty for a product without movements.
_Avoid_: Log, journal, audit trail

**Stock level**:
The quantity of a product that is in the warehouse now. It is never negative.
_Avoid_: Balance, remainder, availability

**Deactivated product**:
A product that the store no longer keeps but whose record and movements remain. Its stock level is zero and it has no new movements until it is activated again.
_Avoid_: Deleted product, archived product
