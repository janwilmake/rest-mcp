Converts a REST API request to an MCP (Model Context Protocol) JSON-RPC request.

REST to MCP conversion rules:

1. Path params come from URL segments after method name
2. Required simple params (string/number/boolean) go in query params
3. Optional simple params go in query params
4. Complex objects/arrays go in request body
5. Special case for tools/call: POST body or GET query params become "arguments"

Note: This focuses on a REST-suitable subset of MCP methods. Server to client
methods or streaming methods like notifications are omitted.
