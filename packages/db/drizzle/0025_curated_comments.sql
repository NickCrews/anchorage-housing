COMMENT ON VIEW "entity_mentions_resolved" IS 'entity_mentions with the entities the decisions in curated_entity_decisions link its evidence key to (entity_ids), and status: linked, conflict, not_an_entity or unlinked.';
--> statement-breakpoint
COMMENT ON VIEW "entities" IS 'One row per entity in curated_entities, with what its linked mentions hold: parcels, living units, homeowner-exempt addresses, listings hosted, owner entities hosted for, registrations, mailing places.';
--> statement-breakpoint
COMMENT ON VIEW "entity_link_proposals" IS 'For each unlinked evidence key, candidate entities and the rule that proposed each, or rule new. Proposals only: nothing is linked until a decision is recorded in curated_entity_decisions.';
--> statement-breakpoint
COMMENT ON VIEW "dwelling_decisions" IS 'The latest decision in curated_dwelling_decisions for each record and dwelling.';
--> statement-breakpoint
COMMENT ON VIEW "dwelling_identities" IS 'Every dwelling id: minted by a rule (dwelling_ids) or created by hand (curated_dwellings), with its street, unit and parcel when made.';
