import { ArgumentsHost, Catch, ExceptionFilter, Logger } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { Response } from 'express';

@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(PrismaExceptionFilter.name);

  catch(exception: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();

    switch (exception.code) {
      case 'P2002': {
        const target = exception.meta?.target;
        const fields = Array.isArray(target) ? target.map(String) : [];
        response.status(409).json({
          statusCode: 409,
          type: 'unique-violation',
          fields,
        });
        break;
      }
      case 'P2025':
        response.status(404).json({
          statusCode: 404,
          type: 'not-found',
        });
        break;
      case 'P2003':
        response
          .status(409)
          .json({ statusCode: 409, type: 'foreign-key-violation' });
        break;
      case 'P2000':
        response.status(400).json({
          statusCode: 400,
          type: 'value-too-long',
        });
        break;
      default:
        // 5xx only: 4xx are expected client errors, so they are not logged.
        this.logger.error(
          `Unhandled Prisma error ${exception.code}`,
          exception.stack,
        );
        response.status(500).json({
          statusCode: 500,
          message: 'Internal server error',
        });
    }
  }
}
