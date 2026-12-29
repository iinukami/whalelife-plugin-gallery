# WhaleLife 图库 插件

独立本地图库：原图保存与去重、描述/标签/用途编辑、语义检索、GIF 保留、ZIP 备份、目录和 GitHub 图包导入。图片理解与 Embedding 模型由用户从主干配置中选择，默认不调用模型；不包含 QQ 或自主性实现。

WhaleLife 交流 QQ 群：**962935021**

## 使用与限制

在插件设置中明确选择图片理解模型和 Embedding 模型。上传/导入后点击“处理缺失的描述与向量”，任务可暂停、继续和重试。主模型明确收藏时自动生成描述与向量，普通收到图片只暂存引用，不自动永久收藏。普通补缺失会保留用户或主模型已编辑的标签与用途；只有明确选择“重新识别”才替换这些字段。

支持 PNG/JPEG/WebP/GIF，单文件上限 25 MiB、4000 万像素；保留 GIF 原字节，识图只采样部分帧。检索按用途和当前模型空间过滤后进行余弦比较。向量模型变化需要重新处理；本地精确扫描不承诺超大图库性能。

数据位于本插件 `data/`：原图、缩略图、SQLite、配置和待处理任务。停用/重启后未完成任务保持暂停。历史失败不等于图片仍失败：页面与 gallery_job 会标明对应图片当前是否已恢复；恢复后无需重试旧任务。公网取图和 GitHub 导入的 DNS 等待也遵守取消与请求超时。归档可恢复，ZIP 恢复会保留已有本地编辑。

公开模型工具：gallery_search、gallery_list、gallery_collect、gallery_manage、gallery_job、gallery_view。主模型直接查看原图受主干多模态工具能力限制，当前 gallery_view 会明确返回 multimodal_required；预处理识图不受影响。QQ 发图由 QQ 插件负责，图库只提供媒体服务。

接口见 [CONTRACT.md](CONTRACT.md)。不捆绑图集；图片来源与许可随用户数据保留，项目代码许可不替代图片许可。

图库卡片支持多选和“全选当前页”。在图库点击“归档所选”，在归档视图点击“恢复所选”。全选只包含当前页或当前检索结果；翻页、切换用途或归档视图会清空选择，普通刷新保留未变化的勾选。批量操作保留原图、描述与已有向量，不额外调用模型；任一图片发生版本冲突时整批不修改，请刷新后重新选择。

## 开发与构建

需要 Node.js 24.22.1 或更新版本、Git。宿主与插件采用同级独立仓库，宿主只用于公开类型与隔离测试，不复制进插件发行包。示例从同一个空父目录开始：

```sh
git clone https://github.com/iinukami/whalelife.git
cd whalelife
npm ci
cd ..
git clone https://github.com/iinukami/whalelife-plugin-gallery.git
cd whalelife-plugin-gallery
npm ci --include=optional --ignore-scripts
npm run build
npm run check
npm test
```

原生构建使用与目标架构一致的 Node.js，完成后会用包内的 sharp 实际编码一张 WebP。Windows x64 执行 `npm run build -- --target=win32-x64`，Apple Silicon 执行 `npm run build -- --target=darwin-arm64`。Linux x64 和 ARM64 分别使用 `--target=linux-x64` 和 `--target=linux-arm64`。

发行候选在干净的已提交检出中运行 `node scripts/package-release.mjs`，生成 `dist/release/gallery-<版本>-<系统>-<架构>.wlpkg.gz` 和摘要。运行 `node scripts/smoke-package.mjs <新版包>` 验收安装和已有图库资料。有经过核验的同平台 0.1.4 或 0.1.5 旧包时，将旧包作为第二个参数验证替换及回退。商店可安装的平台和版本以宿主发行清单为准。

Linux 每种架构共用一份安装包。构建时通过 npm 分别从锁文件安装 glibc 和 musl 的生产依赖，校验两套 ELF 文件的架构及 libc。运行时由 sharp 选择本机的原生模块，适用于无桌面的 Linux 和 Alpine 容器。x64 的 sharp 预编译版要求 CPU 支持 x86-64-v2。

在其他系统上准备 Linux 候选包时，可依次运行 `npm run build -- --linux-candidate=x64` 和 `node scripts/package-release.mjs --linux-candidate=x64`。ARM64 将两处参数都改为 `arm64`。跨平台组包仅校验文件，需要再将同一架构的同一个包分别放到 glibc 和 musl 环境运行。仓库工作流会在 Ubuntu 和断网的 Alpine 容器中执行以下离线验收。

```sh
node scripts/smoke-linux.mjs <安装包路径> <安装包的SHA-256>
```

离线验收只需 Node.js、脚本、安装包及对应摘要。脚本在临时目录生成测试图片并验证预览、双帧 GIF 和重启后数据。临时目录要允许加载原生模块，Linux 需要可读的 `/proc/self/maps`。

升级前可在图库导出备份。原图、描述、标签、向量和设置随 `plugins/gallery/data/` 保留。手工安装的旧版需先核对原发行来源和程序文件清单，再判断能否由商店原地更新。

测试只使用模拟模型/平台和隔离目录，不使用个人账号或正式记忆。兼容测试覆盖当前宿主及既有最低宿主基线；运行测试前须保留宿主 Git 历史。

## 发布与隐私

源码仓库不包含个人配置、凭据、会话记忆、日志、数据库、第三方运行包、node_modules 或构建产物。`.gitignore` 已排除这些目录；提交前仍需检查变更。
