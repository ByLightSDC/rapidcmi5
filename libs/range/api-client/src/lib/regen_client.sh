#!/bin/bash
# Generates the client from the committed swagger.json, which describes only the operations that are used.
# The version of the generator is in openapitools.json in this folder.
# The fixes that two file uploads needed after generation went with those operations.
# added --skip-validate-spec to generate command as workaround for a bug (similar to?)
# https://github.com/OpenAPITools/openapi-generator/issues/1324
npx openapi-generator-cli generate -i ./swagger.json -g typescript-axios -o . --skip-validate-spec --global-property skipFormModel=false
