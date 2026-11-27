# MCP Manager Gateway

> Make MCP work like Skills: discover capabilities progressively, start servers only when needed, and give every agent one stable gateway.

MCP servers are useful, but a large MCP configuration creates a new set of problems:

- every agent connects to many servers at startup, making startup slower;
- complete tool schemas consume context before the agent has done any work;
- rarely used servers stay alive and consume processes and connections;
- each client needs another copy of the same configuration;
- agents can understand existing configuration, but users still have to recreate services one by one.

MCP Manager Gateway, or **MMG**, puts those servers behind one gateway. An agent sees a small discovery surface, searches for the capability it needs, reads the exact schema, and calls the selected tool. Catalog operations do not start downstream services; a `lazy` server starts on its first real call.

```text
Agent / IDE
    │ configure MMG once
    ▼
MCP Manager Gateway
    ├── discover MCPs and tools without starting them
    ├── call an exact tool and start it only when required
    ├── manage users, tokens, permissions, OAuth, and lifecycle
    └── agent proposal → human review → real test → approval
            │
            ├── Filesystem MCP
            ├── Database MCP
            ├── Browser MCP
            └── other stdio / HTTP / SSE / REST services
```

## Why MMG

  * **Small startup footprint:** agents see a few discovery tools, not every downstream schema. See [Progressive discovery](https://github.com/eraycc/mcp-manager-gateway/blob/master/wiki/concepts/progressive-discovery.md).
  * **Lazy startup:** browsing the catalog never starts a service. `lazy` servers start on first call and stop when idle; `eager` stay running; `disabled` are off.
  * **Configure once:** services, credentials, permissions and health are managed centrally and shared across agents. See the [catalog API](https://github.com/eraycc/mcp-manager-gateway/blob/master/wiki/reference/catalog-api.md).
  * **Catalog resilience:** the last good catalog is kept until repeated failures (default 3) mark the owner failed; any successful call or refresh resets the count.
  * **Annotation badges:** upstream read-only, destructive, idempotent and open-world hints are shown as badges. They are declarations, not guarantees.
  * **Connection management:** the **Connections** page lists, filters and disconnects active leases. Disconnecting does not revoke credentials. See [Connection management](https://github.com/eraycc/mcp-manager-gateway/blob/master/wiki/guides/manage-connections.md).
  * **Agent proposals with human approval:** an agent reads your existing MCP config and submits up to 100 proposals. A human reviews, tests and approves each one; proposals cannot bypass review. See the [migration guide](https://github.com/eraycc/mcp-manager-gateway/blob/master/wiki/guides/migrate-mcps.md) and [AGENTS.md](https://github.com/eraycc/mcp-manager-gateway/blob/master/AGENTS.md).

## Install and start

```console
$ uv tool install mcp-manager-gateway
$ mmg
```


## Connect an agent

Create an access token in the Web console. The profile page generates copy-ready HTTP, stdio, Codex, and generic client configuration for the current gateway address.

The Streamable HTTP endpoint is:

```text
http://127.0.0.1:8765/mcp
Authorization: Bearer mcpm_YOUR_TOKEN
```

For clients that cannot connect to a remote HTTP MCP, use the stdio bridge:

```json
{
  "mcpServers": {
    "mcp-manager": {
      "command": "mmg",
      "args": ["stdio", "--url", "http://127.0.0.1:8765"],
      "env": {
        "MCP_MANAGER_TOKEN": "mcpm_YOUR_TOKEN"
      }
    }
  }
}
```

The bridge only connects the client to MMG. Downstream MCP processes still belong to the gateway and follow its lifecycle rules. See [Connect clients](https://github.com/eraycc/mcp-manager-gateway/blob/master/wiki/guides/connect-clients.md).

## Progressive tool use

| Tool | Purpose |
| --- | --- |
| `gateway_search_mcps` | Find MCPs visible to the current token |
| `gateway_search_tools` | Return the full `inputSchema` and exact `gateway_name` |
| `gateway_call` | Invoke a tool with its exact name and schema-valid arguments |
| `gateway_search_resources` | Optionally search resource, prompt and template metadata |
| `gateway_read_resource` | Optionally read a resource or prompt by URI |
| `gateway_mcp_proposals` | Optionally submit or inspect proposals with an authorized administrator token |

Agents should search for the MCP, fetch the tool schema, then call the exact returned name. Discovery never wakes lazy services.

## License

Copyright 2026 eraycc. Licensed under the [Apache License 2.0](https://github.com/eraycc/mcp-manager-gateway/blob/master/LICENSE).
