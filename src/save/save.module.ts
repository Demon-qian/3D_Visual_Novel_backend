import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SaveSnapshotEntity } from './entities/save-snapshot.entity';
import { SaveRepository } from './save.repository';
import { SaveService } from './save.service';

@Module({
  imports: [TypeOrmModule.forFeature([SaveSnapshotEntity])],
  providers: [SaveRepository, SaveService],
  exports: [SaveService],
})
export class SaveModule {}
