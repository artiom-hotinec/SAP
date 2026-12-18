import { ApiTooManyRequestsResponse } from '@nestjs/swagger';

export const TooManyRequests = () =>
  ApiTooManyRequestsResponse({
    description: 'Rate limit exceeded. Retry-After header = seconds to wait.',
    schema: {
      type: 'object',
      properties: { type: { type: 'string', example: 'too-many-requests' } },
    },
  });
