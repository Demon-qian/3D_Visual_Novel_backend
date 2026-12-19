import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { LocationEntity } from './entities/location.entity';
import { SceneLayoutEntity } from './entities/scene-layout.entity';
import { LocationController } from './location.controller';
import { LocationRepository } from './location.repository';
import { LocationService } from './location.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([LocationEntity, SceneLayoutEntity]),
    AuthModule,
  ],
  controllers: [LocationController],
  providers: [LocationRepository, LocationService],
  exports: [LocationService],
})
export class LocationModule {}
