# 邻里 AI 服务平台

面向社区门店的轻量 AI 内容服务市场：商家发布小额需求，创作者展示案例并提交报价，商家选择创作者，创作者交付，商家验收。

**主站**：https://chinadrwang.github.io/ai-service-platform/

> 当前仓库包含静态前端和 Supabase 云端数据结构。未配置 Supabase 前自动运行演示模式，数据仅保存在当前浏览器；不能跨设备共享。

## 项目文件

- **index.html / styles.css / app.js**：主站、服务分类、需求大厅、发布需求、创作者申请和报价。
- **dashboard.html / dashboard.js**：商家查看报价、选定创作者、通过站内消息沟通、验收作品；创作者查看报价、沟通并提交交付链接。
- **admin.html / admin.js**：管理员审核创作者、巡检需求。
- **config.js**：Supabase 公共客户端配置占位。
- **supabase/schema.sql**：数据库表、RLS 权限策略、选定报价和验收函数。
- **terms.html / privacy.html**：试运营服务规则和隐私说明草案。
- **archive/v1-homepage.html**：初版归档。

## 启用云端模式

1. 在 https://supabase.com/ 创建 Supabase 项目。
2. 打开 Supabase 的 SQL Editor，把 **supabase/schema.sql** 全部内容复制进去运行。若执行报错，先修复错误，不要跳过 RLS 安全策略。
3. Supabase → Project Settings → API，复制 Project URL 和 anon / publishable key。
4. 编辑仓库根目录 **config.js**：

~~~js
window.APP_CONFIG = {
  supabaseUrl: "https://你的项目编号.supabase.co",
  supabaseAnonKey: "你的 anon 或 publishable key"
};
~~~

5. 只能使用公开 anon / publishable key。**绝对不要**把 service_role key、数据库密码或 SMTP 密码写入前端文件或 GitHub。
6. Supabase → Authentication → URL Configuration：Site URL 设置为 `https://chinadrwang.github.io/ai-service-platform/`，Redirect URLs 添加相同地址及其子路径通配配置（若控制台支持）。
7. 配置邮件模板和 SMTP。测试登录链接能返回上述 Pages 网站。
8. 提交 config.js 后，GitHub Pages 会自动重新部署。

## 设置管理员

先用自己的邮箱在网站完成一次登录，然后在 Supabase SQL Editor 运行（替换邮箱）：

~~~sql
update public.profiles set is_admin = true where email = '你的管理员邮箱';
~~~

管理员入口：`https://chinadrwang.github.io/ai-service-platform/admin.html`。普通用户不能从网页自行提升管理员权限。

## 审核创作者

创作者提交申请后，管理员在 admin.html 审核通过。也可在 Supabase SQL Editor 手动执行：

~~~sql
update public.creator_profiles set status = 'approved', reviewed_at = now()
where user_id = (select id from auth.users where email = '创作者登录邮箱');
~~~

## 业务流程

1. 商家登录并发布需求。
2. 已审核创作者浏览开放需求并提交价格、交付周期和制作方案。
3. 商家在 dashboard.html 选择报价，数据库函数 `choose_proposal` 校验权限并锁定需求。
4. 创作者提交交付链接。
5. 商家验收，数据库函数 `confirm_delivery` 更新完成状态。

## GitHub Pages

仓库 Settings → Pages：Source 选择 Deploy from a branch；Branch 选择 main；Folder 选择 / (root)。在 Actions 中确认 pages build and deployment 成功。

- 主站：https://chinadrwang.github.io/ai-service-platform/
- 工作台：https://chinadrwang.github.io/ai-service-platform/dashboard.html
- 管理后台：https://chinadrwang.github.io/ai-service-platform/admin.html

## 正式运营前必须完成

- 配置 Supabase、邮件服务、数据库备份与监控，并做真实双账号端到端测试。
- 将学院合作标识替换为真实且已获授权的名称与 Logo；填写真实运营主体、客服联系渠道。
- 完成服务协议、隐私说明、投诉流程和适用法律审查。
- 明确服务范围、价格、修改次数、交付格式、素材版权和退款争议规则。
- 评估支付服务商并完成合规审核后，再考虑支付、分账或资金托管。

**当前不提供在线支付、资金托管、自动分账或保证金收取。** 页面参考价不是成交承诺，商家和创作者须在开始制作前确认最终价格与交付标准。平台目前依赖 Supabase JS v2 CDN；若目标用户网络无法访问 CDN，应改为自托管静态依赖。
