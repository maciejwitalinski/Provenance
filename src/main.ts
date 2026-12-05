import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { McpStdioLogger, McpStdioServer } from '@nestjs/mcp';
import { AppModule } from './app.module.js';

const serveHttp = process.env.MCP_TRANSPORT === 'http';

async function bootstrap(): Promise<void> {
  if (!serveHttp) {
    const context = await NestFactory.createApplicationContext(AppModule, {
      logger: new McpStdioLogger(),
    });
    await context.get(McpStdioServer).listen();
    await context.close();
    return;
  }
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  const port = app.get(ConfigService).getOrThrow<number>('mcp.port');
  await app.listen(port);
}

void bootstrap();