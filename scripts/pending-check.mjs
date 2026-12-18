const target = process.argv[2];

const pending = {
  integration: {
    title: '真实 MySQL 集成测试',
    detail:
      '尚未实现：需先完成本机 3308 独立 MySQL 实例与测试库 vn_game_test，再补充事务回滚、归属、版本冲突、幂等重试与并发仅推进一次的集成测试。',
    next: '实施计划见 plans/阶段一-工程底座与契约基线.md；命令入口保留为 npm run test:integration。',
  },
  story: {
    title: '剧情图校验',
    detail:
      '尚未实现：需先完成剧情 JSON schema、稳定业务 ID 规则与图结构校验器，并接入 CI 与启动校验。',
    next: '实施计划见 plans/阶段一-工程底座与契约基线.md；命令入口保留为 npm run validate:story。',
  },
};

const item = pending[target];

if (!item) {
  console.error(`未知的待实现检查项：${String(target ?? '')}`);
  process.exitCode = 1;
} else {
  console.error(`[未实现] ${item.title}：${item.detail}`);
  console.error(item.next);
  process.exitCode = 1;
}
