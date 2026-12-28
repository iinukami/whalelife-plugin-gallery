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

图库按运行 Node.js 的系统和架构打包。Apple Silicon 使用 ARM64 版 Node.js，在 Mac 上执行 `npm run build -- --target=darwin-arm64`。Windows x64 使用 `npm run build -- --target=win32-x64`。请分别在对应机器执行上面的依赖安装步骤，以取得该平台的 sharp 与 libvips。构建会使用包内的原生模块实际编码一张 WebP。

发行候选在干净的已提交检出中运行 `node scripts/package-release.mjs`，生成 `dist/release/gallery-<版本>-<系统>-<架构>.wlpkg.gz` 和摘要。运行 `node scripts/smoke-package.mjs <新版包>` 验收安装和已有图库资料；有经过核验的同平台旧包时，将旧包作为第二个参数验证替换及回退。仓库的「图库原生发行包验收」工作流分别在 Windows x64 和 Apple Silicon 执行这些检查，通过后保存候选附件。商店可安装的平台和版本以宿主发行清单为准。

升级前可在图库导出备份。原图、标签及向量随 `plugins/gallery/data/` 保留，插件配置由宿主管理。0.1.4 的官方发行包仅登记 Windows x64。对于手工安装的 Mac 旧版，需先核对原发行来源和程序文件清单，再判断能否由商店原地更新。

测试只使用模拟模型/平台和隔离目录，不使用个人账号或正式记忆。兼容测试覆盖当前宿主及既有最低宿主基线；运行测试前须保留宿主 Git 历史。

## 发布与隐私

源码仓库不包含个人配置、凭据、会话记忆、日志、数据库、第三方运行包、node_modules 或构建产物。`.gitignore` 已排除这些目录；提交前仍需检查变更。
