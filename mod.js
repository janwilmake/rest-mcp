/**
 * Configuration object mapping MCP methods to their parameter requirements
 * @type {Object.<string, {pathParams?: string[], requiredParams?: string[], optionalParams?: string[]}>}
 */
const mcpMethods = {
  ping: {},
  initialize: {},
  "tools/list": { optionalParams: ["cursor"] },
  "tools/call": { pathParams: ["name"] },
  "resources/list": { optionalParams: ["cursor"] },
  "resources/read": { requiredParams: ["uri"] },
  "resources/subscribe": { requiredParams: ["uri"] },
  "resources/unsubscribe": { requiredParams: ["uri"] },
  "resources/templates/list": { optionalParams: ["cursor"] },
  "prompts/list": { optionalParams: ["cursor"] },
  "prompts/get": { pathParams: ["name"] },
  "logging/setLevel": { requiredParams: ["level"] },
};

/**
 * Converts a REST API request to an MCP (Model Context Protocol) JSON-RPC request.
 *
 * REST to MCP conversion rules:
 * 1. Path params come from URL segments after method name
 * 2. Required simple params (string/number/boolean) go in query params
 * 3. Optional simple params go in query params
 * 4. Complex objects/arrays go in request body
 * 5. Special case for tools/call: POST body or GET query params become "arguments"
 *
 * Note: This focuses on a REST-suitable subset of MCP methods. Server to client
 * methods or streaming methods like notifications are omitted.
 *
 * @param {Request} request - The incoming REST request to convert
 * @returns {Promise<Request|null>} A new Request object with MCP JSON-RPC payload, or null if no matching method found
 * @throws {Error} When required parameters are missing
 *
 * @example
 * // Convert a GET request to tools/call
 * const restRequest = new Request('https://api.example.com/tools/call/my-tool?arg1=value1');
 * const mcpRequest = await convertRestToMcp(restRequest);
 *
 * @example
 * // Convert a POST request to tools/call with body
 * const restRequest = new Request('https://api.example.com/tools/call/my-tool', {
 *   method: 'POST',
 *   body: JSON.stringify({ arg1: 'value1', arg2: 42 })
 * });
 * const mcpRequest = await convertRestToMcp(restRequest);
 */
export async function convertRestToMcp(request) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  // Find matching MCP method
  const matchedMethod = Object.keys(mcpMethods).find((mcpMethod) => {
    const methodPath = `/${mcpMethod}`;
    return path === methodPath || path.startsWith(`${methodPath}/`);
  });

  if (!matchedMethod) {
    return null;
  }

  const methodConfig = mcpMethods[matchedMethod];
  const methodPath = `/${matchedMethod}`;
  const restPath = path.slice(methodPath.length);

  // Extract path parameters
  const pathSegments = restPath.split("/").filter((s) => s);
  const pathParams = {};
  if (methodConfig.pathParams) {
    methodConfig.pathParams.forEach((paramName, index) => {
      if (pathSegments[index]) {
        pathParams[paramName] = decodeURIComponent(pathSegments[index]);
      }
    });
  }

  // Extract query parameters
  const queryParams = {};
  const allParams = [
    ...(methodConfig.requiredParams || []),
    ...(methodConfig.optionalParams || []),
  ];
  allParams.forEach((paramName) => {
    const value = url.searchParams.get(paramName);
    if (value !== null) {
      queryParams[paramName] = parseValue(value);
    }
  });

  // Check for required parameters
  const missingParams = (methodConfig.requiredParams || []).filter(
    (param) => !(param in pathParams) && !(param in queryParams)
  );
  if (missingParams.length > 0) {
    throw new Error(`Missing required parameters: ${missingParams.join(", ")}`);
  }

  // Build MCP params
  const mcpParams = {
    ...pathParams,
    ...queryParams,
  };

  // Special handling for tools/call
  if (matchedMethod === "tools/call") {
    if (method === "POST") {
      // POST: body becomes the arguments parameter
      try {
        const bodyData = await request.json();
        if (bodyData && typeof bodyData === "object") {
          mcpParams.arguments = bodyData;
        }
      } catch (e) {
        // If body parsing fails, arguments will be undefined (which is allowed)
      }
    } else {
      // GET: collect all query parameters (except special ones) into arguments object
      const args = {};
      const specialParams = new Set(["progressToken"]);

      for (const [key, value] of url.searchParams.entries()) {
        if (!specialParams.has(key)) {
          args[key] = parseValue(value);
        }
      }

      // Only set arguments if there are actual parameters
      if (Object.keys(args).length > 0) {
        mcpParams.arguments = args;
      }
    }
  }

  // Add meta fields for progress tracking
  const progressToken = url.searchParams.get("progressToken");
  if (progressToken) {
    mcpParams._meta = { progressToken };
  }

  // Build MCP request body
  const mcpRequestBody = {
    jsonrpc: "2.0",
    id: crypto.randomUUID(),
    method: matchedMethod,
    params: mcpParams,
  };

  // Create new web-standard Request with MCP JSON-RPC payload
  return new Request(url.origin, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...Object.fromEntries(request.headers.entries()), // Preserve original headers
    },
    body: JSON.stringify(mcpRequestBody),
  });
}

/**
 * Parses a string value into the appropriate JavaScript type.
 * Handles boolean, null, number, and string conversions.
 *
 * @param {string} value - The string value to parse
 * @returns {boolean|null|number|string} The parsed value in its appropriate type
 */
function parseValue(value) {
  if (value === "true") return true;
  if (value === "false") return false;
  if (value === "null") return null;

  // Try to parse as number
  if (!isNaN(value) && !isNaN(parseFloat(value))) {
    return parseFloat(value);
  }

  return value;
}
