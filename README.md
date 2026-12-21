# MultiLang OJ

**面向 Java、C 和 C++ 的本地编程评测工作台。** 在浏览器中编写题目与测试用例，运行自定义输入，并通过逐用例判定定位提交失败的原因。

## 评测机制

- **可配置的判题规则。** 题面、执行规则和有序用例分别存储。每道题可设置运行时间与输出字节上限，按换行归一化后的文本精确匹配，或按空白分隔的词元比较。公开示例随题面展示，隐藏用例由本机题目管理入口维护。
- **一次编译，逐用例执行。** 正式提交只编译一次，每个用例在独立的工作目录中运行。评测区分编译失败、运行错误、超时、输出超限和答案错误，并记录各用例的判定与耗时。
- **自测和正式评测。** 自测使用编辑器输入，返回程序输出和耗时。正式评测使用题库用例，提交源码和评测结果保存在 MySQL 中，可从历史记录回看。

## 工作台

### 自定义输入

在题面旁编写并运行代码。内置题目「山径灯笼」的示例自测输出为 `3`。

![练习工作台中的题面、Java 编辑器、自测输入和输出](docs/screenshots/practice-trial.png)

### 逐用例判定

打开提交历史，查看公开和隐藏用例的判定与耗时，并回看当时提交的源码。

![提交历史中的 Java 记录显示通过，详情列出两个公开示例和两个隐藏用例](docs/screenshots/submission-history.png)

### 题目管理

编辑题面、执行规则、公开示例和隐藏用例。每条用例包含标准输入与期望输出。

![题目管理界面中的题面草稿、评测规则和公开示例](docs/screenshots/problem-authoring.png)

## 本地启动

### 1. 准备环境

安装 JDK 17、Maven 3.6+ 和 MySQL 8。将 GCC 和 G++ 加入 `PATH`。Linux 还需在 `PATH` 上提供 `mkfifo`，通常由 coreutils 提供。

在 MySQL 中创建独立的数据库，并给本机数据库账号授予该库的读写和建表权限。

```sql
CREATE DATABASE local_judge CHARACTER SET utf8mb4;
```

如需迁移已有题目，可在题目管理页录入有权使用的题面、独立用例和执行规则。

### 2. 构建并启动

在仓库根目录打开 PowerShell。把 `OJ_DB_USER` 设为数据库账号。有密码时执行下方的密码输入命令。

```powershell
$env:OJ_DB_USER = 'local_judge'
$env:OJ_DB_PASSWORD = Read-Host -MaskInput 'MySQL 密码'
mvn verify
java -jar target/local-judge-2.0.0.jar
```

打开 <http://127.0.0.1:8080>。首次启动会自动建表，并在空库载入「山径灯笼」。打开题面即可运行自测。Java 提交的入口为 `public class Main`。

| 环境变量 | 默认值 | 用途 |
| --- | --- | --- |
| `OJ_DB_URL` | `jdbc:mysql://127.0.0.1:3306/local_judge` | JDBC 连接地址 |
| `OJ_DB_USER` | `local_judge` | MySQL 账号 |
| `OJ_DB_PASSWORD` | 空 | MySQL 密码 |
| `OJ_PORT` | `8080` | 本地端口 |
| `OJ_SEED_SAMPLE` | `true` | 设为 `false` 可从空题库启动 |
| `OJ_JAVAC` / `OJ_JAVA` | `javac` / `java` | Java 17 工具链 |
| `OJ_CC` / `OJ_CXX` | `gcc` / `g++` | C17 和 C++17 工具链 |

Windows 上也可将工具链变量设为对应可执行文件的绝对路径。

### 3. 验证完整流程

`mvn verify` 检查判题规则、输入边界、进程超时和输出上限。端到端检查需要 Python 3 和已启用示例题的本地服务。在仓库根目录另开终端执行：

```sh
python tools/smoke.py
```

正常情况下，脚本会依次打印三种语言通过并能读回提交记录、自测与失败判定、题目创建和归档结果。最后一行是 `authoring, example visibility and archive checked`。脚本会在数据库保存示例提交并创建一条随后归档的验证题，请在开发或测试库运行。

如果服务使用 `OJ_PORT=8082`，在运行脚本的终端中设置 `OJ_TEST_URL`。脚本会自行追加 `/api/v2`。

```powershell
$env:OJ_TEST_URL = 'http://127.0.0.1:8082'
python tools/smoke.py
```

```sh
OJ_TEST_URL=http://127.0.0.1:8082 python3 tools/smoke.py
```

## HTTP API

以下路径均以 `/api/v2` 为前缀。

| 方法与路径 | 用途 |
| --- | --- |
| `GET /exercises` | 列出可练习的题目 |
| `GET /exercises/{slug}` | 获取题面、规则与公开示例 |
| `POST /exercises/{slug}/trials` | 用自定义输入运行，结果不写入提交历史 |
| `POST /exercises/{slug}/attempts` | 执行正式评测并保存提交 |
| `GET /attempts` · `GET /attempts/{id}` | 查询近期提交及详情 |
| `GET /authoring/exercises` · `GET /authoring/exercises/{slug}` | 查阅题目与完整用例 |
| `POST /authoring/exercises` · `PUT /authoring/exercises/{slug}` | 创建、编辑或归档题目 |

后端使用 Spring Boot 和 MySQL，浏览器端使用原生 JavaScript。

## 运行边界

服务默认监听 `127.0.0.1`，面向单用户。提交程序以启动服务的操作系统账号运行，工作目录、超时和输出限制只用于单次评测的资源管理。提交程序拥有该账号的权限，请在本机运行可信代码。

## 许可证

[MIT](LICENSE)
