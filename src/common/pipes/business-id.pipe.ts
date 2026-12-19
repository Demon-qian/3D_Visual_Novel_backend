import {
  HttpStatus,
  Injectable,
  type PipeTransform,
} from '@nestjs/common';
import { DomainException } from '../domain.exception';
import { BUSINESS_ID_PATTERN } from '../../story/content/story-schema';

@Injectable()
export class BusinessIdPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (typeof value !== 'string' || !BUSINESS_ID_PATTERN.test(value)) {
      throw new DomainException(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_FAILED',
        '参数不是合法业务 ID',
      );
    }
    return value;
  }
}
