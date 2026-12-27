# Immutable movements and a derived stock level

Movements are never changed or deleted, and the stock level of a product is not stored: it is the sum of its receipts minus the sum of its withdrawals. We chose this so that the history always explains the stock level and shows who recorded what, including mistakes. A mistake is corrected by recording the opposite movement.

## Considered Options

- **Editable movements**: simpler to correct, but the history would no longer show what was recorded originally, and changing an old receipt could make the stock level negative at a later moment.
- **Stock level stored with the product**: faster to read, but it is a second source of truth that can drift from the movements. It can be added later without an API change if summing becomes too slow.

## Consequences

- A withdrawal must check the stock level and record the movement in one immediate transaction, so that simultaneous withdrawals cannot make the stock level negative.
- Movements cannot be backdated, because the stock level would then have to be checked at every later moment too.
- Listing products sums all their movements, so the cost grows with the history.
