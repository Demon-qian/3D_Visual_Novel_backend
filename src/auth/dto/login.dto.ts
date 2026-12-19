import { ApiProperty } from '@nestjs/swagger';
import { Transform, type TransformFnParams } from 'class-transformer';
import { IsString, Length } from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'demo_player', description: '用户名' })
  @Transform(({ value }: TransformFnParams): unknown =>
    typeof value === 'string' ? value.trim() : (value as unknown),
  )
  @IsString()
  @Length(1, 64)
  username!: string;

  @ApiProperty({ example: 'your-password', description: '密码', format: 'password' })
  @IsString()
  @Length(1, 128)
  password!: string;
}
