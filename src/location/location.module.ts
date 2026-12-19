import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LocationEntity } from './entities/location.entity';
import { SceneLayoutEntity } from './entities/scene-layout.entity';
import { LocationRepository } from './location.repository';
import { LocationService } from './location.service';

@Module({
  imports: [TypeOrmModule.forFeature([LocationEntity, SceneLayoutEntity])],
  providers: [LocationRepository, LocationService],
  exports: [LocationService],
})
export class LocationModule {}
