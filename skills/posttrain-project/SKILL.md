---
name: posttrain-project
description: 核对当前身份、项目和平台角色。
---

# 后训练 project

posttrain_project_read({query,args}) 是闭合只读入口，不能传任意远程工具名或 URL。常用 query：list_projects；list_base_models({page})；list_project_models/list_datasets/list_training_jobs({projectId,page})；read_training_inputs/read_model_quota/list_model_import_sources/list_model_imports({projectId})；read_model_import({projectId,importId})。按 next_page 翻页，ID 和项目来自真实回执。
