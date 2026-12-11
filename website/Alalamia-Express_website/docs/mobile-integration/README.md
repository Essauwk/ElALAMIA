# Rider mobile developer handoff

The stable versioned base path is /api/v1/rider. The backend owns offers, order transitions, GPS eligibility and posted balances. The actual mobile build and physical field verification remain pending.

- [OpenAPI](openapi.json), [Postman collection](postman-collection.json) and [Postman development environment](postman-development-environment.json)
- [Authentication and recovery](authentication.md)
- [API examples, GPS, WebSocket, and wallet](api-guide.md)
- [Rider and order states](state-machines.md)
- [Push provider integration](push-notifications.md)
- [Environment and pilot walkthrough](pilot.md)

Regenerate the JSON artifacts from the project root with node scripts/mobile-contract.mjs. Existing simulator and legacy client endpoints remain available.
