# Live integration validation

Use this procedure when checking a provider integration against a real, authorized session.

- Use the provider's documented read-only operations and the user's existing authenticated browser session.
- Record only the provider, operation, aggregate outcome, and reproducible application version.
- Do not record account identifiers, browser profile details, local paths, IP addresses, process IDs, tokens, cookies, or raw diagnostic logs.
- Keep fixtures and test credentials synthetic; do not transfer a user's session into CI.
- Distinguish a successful read from a complete catalog, search, or transfer capability.
- Keep any private operational notes outside the repository.
