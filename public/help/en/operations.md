# Operations

Every operation has a number (2026-00042), a printable act and an entry in the journal.

| Operation | From | To |
|---|---|---|
| Receiving | — | In stock or In use |
| Shipment | In stock, In use | In transit (until accepted) |
| Acceptance | In transit | In use / In stock, or Missing for what did not arrive |
| Assignment | any working state | holder or room changes |
| Put into use / Move to stock | In stock ↔ In use | |
| Send to repair / Back from repair | | Under repair and back, with cost |
| Maintenance | | next maintenance date, parts, meter |
| Disposal | | Awaiting disposal → Disposed after approval |
| Audit | a site | not found → Missing, found again → In stock |

## Shipments and acceptance

The sender ships; the receiving site ticks what arrived. What did not arrive becomes **Missing** and the sender is told. A shipment in transit can be cancelled by the sender.

## Disposal with four eyes

Settings → Rules: a disposal can need approval, and the approver can be required to be another person. The reason is always required.

## Acts

Each operation prints as an act with the company details, the list of units with costs and signature lines with names: who handed over, who received, the responsible persons of the sites.
