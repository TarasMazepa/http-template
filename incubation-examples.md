# HTTP Template Specification: End-to-End Examples

Part of the [HTTP Template specification](incubation.md): examples that cross all the formats.

Sections keep the numbers they had when the specification was one document, so a reference such as "Section 1.4.6" still holds. [incubation.md](incubation.md) lists the document each section is in.

## 1.5 End-to-End Examples


### 1.5.1 Example 1: Complex User Update Request

*This request is hydrated via the `hydrate(template, data, streams = [])` 3-argument signature.*

**`update-user.httpt` (The Template)**
```http
POST /v1/users/update HTTP/1.1
Host: {{ api-host | raw }}
Authorization: Bearer {{ token | raw }}
Content-Type: application/json

{
  "{{ dynamic-field | json-key }}": {{ metadata-object | json-value }},
  "name": {{ username | json-value }},
  "description": "User bio: {{ bio | json-string }}",
  "avatar-b64": "{{ avatar-stream | stream-as-base64 }}"
}
```

**`data.json` (The Hydration Context)**
```json
{
  "api-host": "api.example.internal",
  "token": "abc123xyz",
  "dynamic-field": "user preferences",
  "metadata-object": { "theme": "dark", "notifications": false },
  "username": "Generic User",
  "bio": "Software Engineer\nLikes \"South Park\"",
  "avatar-stream": { "provided": 0 }
}
```

**Passing the Native Stream (SDK Example)**
```javascript
// The streams argument is passed as native memory objects
const fileStream = fs.createReadStream('./images/profile.png');
const resolved = hydrate(template, data, [ fileStream ]);
```

**`.httpt-r` (The Hydrated/Resolved Output before client execution)**
```http
POST /v1/users/update HTTP/1.1
Host: api.example.internal
Authorization: Bearer abc123xyz
Content-Type: application/json

{
  "user preferences": {"theme":"dark","notifications":false},
  "name": "Generic User",
  "description": "User bio: Software Engineer\nLikes \"South Park\"",
  "avatar-b64": "iVBORw0KGgoAAAANSUhEU..."
}
```

### 1.5.2 Example 2: Binary File Upload

*This request is hydrated via the `hydrate(template, data, streams = [])` 3-argument signature.*

**`upload-document.httpt` (The Template)**
```http
PUT /api/documents/{{ folder-name | url }}/{{ file-name | url }} HTTP/1.1
Host: api.example.com
Content-Type: application/octet-stream

{{ document-stream | stream-as-is }}
```

**`data.json` (The Hydration Context)**
```json
{
  "folder-name": "user uploads",
  "file-name": "report #1.pdf",
  "document-stream": { "provided": 0 }
}
```

**Passing the Native Stream (SDK Example)**
```javascript
// The streams argument is passed as native memory objects
const fileStream = fs.createReadStream('./docs/report.pdf');
const resolved = hydrate(template, data, [ fileStream ]);
```

**`.httpt-r` (The Hydrated/Resolved Output before client execution)**
```http
PUT /api/documents/user%20uploads/report%20%231.pdf HTTP/1.1
Host: api.example.com
Content-Type: application/octet-stream
:httpt-body-type: base64

JVBERi0xLjQKJ...

```

### 1.5.3 Example 3: Hydrated Requests to JSON

*Note: The original template for this output was hydrated via the `hydrate(template, data, streams = [])` 3-argument signature.*

Given the hydrated `.httpt-r` string from **Example 1**:

```http
POST /v1/users/update HTTP/1.1
Host: api.example.internal
Authorization: Bearer abc123xyz
Content-Type: application/json
:httpt-body-type: json

{
  "user preferences": { "theme": "dark", "notifications": false },
  "name": "Generic User"
}
```

The Parse Stage will output the following IR JSON:

```json
{
  "schema-version": "1.0",
  "host": "api.example.internal",
  "method": "POST",
  "uri": "/v1/users/update",
  "headers": [
    { "name": "Authorization", "value": "Bearer abc123xyz" },
    { "name": "Content-Type", "value": "application/json" }
  ],
  "body": {
    "json": {
      "user preferences": {
        "theme": "dark",
        "notifications": false
      },
      "name": "Generic User"
    }
  }
}
```

### 1.5.4 Example 4: A Bodyless Request (GET)

When a request does not contain a body, the `body` key is completely omitted from the Intermediate Representation.

Given the following hydrated `.httpt-r` string:

```http
GET /api/v1/search?q=term HTTP/1.1
Host: api.example.com
Authorization: Bearer abc123xyz

```

The Parse Stage will output the following IR JSON:

```json
{
  "schema-version": "1.0",
  "host": "api.example.com",
  "method": "GET",
  "uri": "/api/v1/search?q=term",
  "headers": [
    { "name": "Authorization", "value": "Bearer abc123xyz" }
  ]
}
```

### 1.5.5 Example 5: A Response

Given the following hydrated `.httpt-r` string:

```http
HTTP/1.1 404 Not Found
Content-Type: application/json
Set-Cookie: session=abc123
Set-Cookie: seen=1
:httpt-body-type: json

{ "error": "no such user", "id": 123 }
```

The Parse Stage will output the following IR JSON. The reason phrase is dropped, and there is no `method`, `uri` or `host`:

```json
{
  "schema-version": "1.0",
  "status": 404,
  "headers": [
    { "name": "Content-Type", "value": "application/json" },
    { "name": "Set-Cookie", "value": "session=abc123" },
    { "name": "Set-Cookie", "value": "seen=1" }
  ],
  "body": {
    "json": {
      "error": "no such user",
      "id": 123
    }
  }
}
```
