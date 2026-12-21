# frontend-clients-devops-api

`src/lib/swagger.json` describes only the operations and the types that this repository uses. To
use another one, add its path and its schemas to that file and its API group to `src/index.ts`.

To generate the client again from that file (Java 11 or later is needed):

```
cd libs/frontend/clients/devops-api/src/lib
./regen_client.sh
```

The script runs the generator through the npx wrapper of `@openapitools/openapi-generator-cli`, which
downloads generator 7.14.0 from Maven Central on its first run. To run it offline, install the npm
dependencies and put `openapi-generator-cli-7.14.0.jar` first at
`node_modules/@openapitools/openapi-generator-cli/versions/7.14.0.jar`, which is where the wrapper
looks unless `storageDir` is set in `openapitools.json`.
