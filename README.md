# 帧颜兰台序人事管理平台

一个面向招聘、人事档案和组织权限管理的轻量级 Web 管理系统。项目采用单页前端配合 Node.js 后端服务，支持招聘流程跟进、员工档案维护、综合看板统计、角色权限配置和简历文件管理。

## 功能概览

### 综合看板

- 招聘漏斗：展示邀约、到面、一面通过、二面通过、录用、入职到岗等关键节点。
- 阶段转化率：按时间范围统计各阶段转化表现。
- 人员概览：统计在职人数、正式员工、实习员工、离职人数、新员工离职率等指标。
- 组织分析：按组别查看在职人数分布。
- 留存分析：支持整体留存率、留存明细和离职原因分布。
- 招聘需求进度：按月份、岗位和需求类型跟踪需求完成情况。

> 说明：招聘进度页中的过程录入数据不会默认计入综合看板汇总，避免过程数据影响最终经营统计；员工类指标以员工档案为准。

### 招聘进度

- 候选人录入、编辑、删除和详情查看。
- 支持邀约、到面、一面、二面、录用、到岗等流程节点维护。
- 支持候选人重单提示、分页、筛选和批量导入导出。
- 支持招聘需求录入和需求状态跟踪。
- 新增候选人时支持上传简历，简历可在候选人详情中查看和管理。

### 员工档案

- 在职员工档案管理：入职信息、岗位信息、薪资信息、组织归属等。
- 离职员工档案管理：离职日期、离职原因、离职办理进度等。
- 支持在职和离职员工的导入、导出、详情查看和流程维护。
- 候选人到岗后可自动生成员工档案，减少重复录入。

### 管理后台

- 用户与权限：创建用户、配置角色、启停账号、设置单用户权限。
- 角色模板：维护不同角色的模块访问、编辑和数据范围权限。
- 组织架构：维护部门、小组、组长等组织基础信息。
- 基础数据：维护城市 Base、岗位、招聘配置等基础字典。

### 文件管理

- 支持 PDF、Word、图片等格式的简历上传。
- 支持按候选人管理简历文件。
- 文件优先存储到阿里云 OSS；OSS 不可用时可回退到服务器本地存储。

## 技术栈

- 前端：原生 HTML、CSS、JavaScript 单页应用
- 后端：Node.js、Express
- 数据库：MySQL / MariaDB
- 鉴权：JWT
- 文件上传：Multer
- 文件存储：阿里云 OSS，支持本地兜底存储
- 进程管理：PM2

## 目录结构

```text
hr-backend/
├── public/
│   └── index.html          # 前端单页应用
├── server.js               # Express 后端服务
├── schema.sql              # 数据库初始化脚本
├── package.json            # Node.js 项目配置
├── ecosystem.config.js     # PM2 配置
├── .env.example            # 环境变量示例
├── 部署说明.md              # 服务器部署说明
└── README.md
```

## 本地运行

### 1. 安装依赖

```bash
npm install
```

### 2. 初始化数据库

先创建数据库并导入表结构：

```bash
mysql -u root -p < schema.sql
```

### 3. 配置环境变量

复制环境变量示例：

```bash
cp .env.example .env
```

按实际情况修改 `.env`：

```env
PORT=3000
JWT_SECRET=change_this_to_a_long_random_string
ADMIN_DEFAULT_USERNAME=admin
ADMIN_DEFAULT_PASSWORD=change_me_after_first_login

DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASS=your_mysql_password
DB_NAME=hr_system

OSS_REGION=oss-cn-hangzhou
OSS_KEY_ID=your_access_key_id
OSS_KEY_SECRET=your_access_key_secret
OSS_BUCKET=your_bucket_name
```

如果暂时不配置 OSS，系统会在 OSS 上传失败时回退到服务器本地目录保存文件。

### 4. 启动服务

```bash
npm start
```

启动后访问：

```text
http://localhost:3000
```

## 生产部署

推荐使用 Nginx + PM2：

```bash
npm install --omit=dev
pm2 start ecosystem.config.js
pm2 save
```

建议由 Nginx 对外暴露 `80/443` 端口，并反向代理到 Node.js 服务端口，例如 `127.0.0.1:3000`。

更完整的部署步骤见 [部署说明.md](./部署说明.md)。

## 安全说明

- 不要提交 `.env`、数据库备份、真实用户数据或服务器密码。
- `JWT_SECRET` 必须在生产环境替换为随机长字符串。
- 生产环境建议使用 HTTPS。
- OSS Bucket 建议设置为私有读写，通过后端签名链接下载或预览文件。
- 上传到 GitHub 前请确认 `.gitignore` 已排除 `node_modules/`、`.env`、本地预览数据和临时文件。

## 适用场景

该系统适合中小型团队进行招聘过程管理、人事档案维护和组织权限配置，也适合作为轻量级 HR 管理系统的二次开发基础。
