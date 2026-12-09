---
name: h-agent-delivery-demo
description: 查询星河、北辰的 A/B/C 演示项目交付状态，解释适用制度，推演新版影响，核对合作方参会和接触原始数据的办理条件。
---

# 跨项目交付演示

1. 查项目目前能否交付、还缺什么或客户刚签是否生效时，调用 `get_demo_delivery_status`。已知项目传 `projectId`，查看全局时省略。每轮读取当前状态，并引用返回的版本、条款与相关确认流水。
2. 用户问假如新版也应用于存量申请会发生什么时，调用 `simulate_demo_delivery_policy`，传入具体制度版本，例如 `xinghe-v2`。标明结果是假设，指出新增缺项和范围外的项目。
3. 用户同时明确要求录入模拟确认并提供流水号时，调用 `record_demo_delivery_confirmation`。成功后重新查询该项目，用新返回的状态和流水回答。
4. 用户问星河合作方怎样参与项目时，调用 `check_demo_partner_participation`。已知用途传 `meeting` 或 `raw_data`。工具返回 `needs_clarification` 时，先问它返回的用途问题。
5. 用户要交付简报时，先查当前状态，再根据工具结果列出状态变化、待办、条款与流水。需要实际文件时，按当前会话可用的文档能力生成。
