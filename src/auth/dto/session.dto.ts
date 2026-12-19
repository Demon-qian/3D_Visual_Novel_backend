import { ApiProperty } from '@nestjs/swagger';

export class SessionUserDto {
  @ApiProperty({ example: '1' })
  id!: string;

  @ApiProperty({ example: 'demo_player' })
  username!: string;

  @ApiProperty({ type: String, nullable: true, example: '演示玩家' })
  displayName!: string | null;
}

export class SessionResponseDto {
  @ApiProperty({ example: true })
  authenticated!: boolean;

  @ApiProperty({ type: SessionUserDto, nullable: true })
  user!: SessionUserDto | null;
}
