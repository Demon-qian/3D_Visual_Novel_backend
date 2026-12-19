import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import { ErrorResponseDto } from '../common/error-response.dto';
import { SESSION_COOKIE_NAME } from '../config/env';

export const OPENAPI_TITLE = '3D Visual Novel API';
export const OPENAPI_VERSION = '0.2.0';

export function createOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle(OPENAPI_TITLE)
    .setDescription('3D 视觉小说前后端 REST 契约')
    .setVersion(OPENAPI_VERSION)
    .addCookieAuth(SESSION_COOKIE_NAME, { type: 'apiKey', in: 'cookie' })
    .build();
  return SwaggerModule.createDocument(app, config, {
    extraModels: [ErrorResponseDto],
  });
}

export function serializeOpenApiDocument(document: OpenAPIObject): string {
  return `${JSON.stringify(document, null, 2)}\n`;
}
