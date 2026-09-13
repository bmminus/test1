# ChatGPT + Claude Code 업무 보고서 하네스

ChatGPT가 작업을 계획하고 결과를 검토하며, Claude Code 프로세스가 분석·작성·검토 작업을 수행하는 로컬 실행 패키지입니다.

현재 진입점은 로컬 명령 실행이 가능한 Codex 대화입니다. 일반 ChatGPT 웹 대화와의 자동 연결은 구현하지 않았습니다. 웹 ChatGPT에서 직접 실행하려면 별도의 인증된 연결 계층이 필요합니다. OpenAI API 호출이나 API 키는 이 버전에 필요하지 않습니다.

## Codex 플러그인

`.codex-plugin/plugin.json`과 `skills/internal-report/SKILL.md`를 포함합니다. 플러그인 이름은 `report-harness`, 표시 이름은 `멀티에이전트 업무 보고서`입니다. 개인 마켓플레이스에 등록 후 설치하고 새 대화에서 “멀티에이전트 업무 보고서 플러그인으로 이 자료를 분석해 보고서를 작성해줘”라고 요청합니다.

스킬은 설치 위치를 기준으로 실행기를 찾고 사용자의 작업 폴더에 결과를 저장합니다. 플러그인 자체에는 사용자 자료와 계정 인증을 포함하지 않습니다. 다른 PC에서는 패키지를 등록·설치하고 Node.js 24 이상과 Claude Code 로그인을 준비해야 합니다.

Windows에서는 패키지 폴더의 `install.ps1`을 일반 PowerShell에서 실행하면 개인 마켓플레이스 등록과 설치를 진행합니다. 등록 도구에는 Python이 필요하며 Codex에 번들된 Python을 우선 사용합니다. `./install.ps1 -ValidateOnly`는 설정 변경 없이 설치 사전 검사만 수행합니다. 동명 플러그인이 이미 있으면 덮어쓰지 않고 중단합니다.

## 다른 PC에서 시작

1. Codex 설치와 로그인, Node.js 24 이상, Claude Code 설치와 로그인을 완료합니다.
2. 이 폴더를 복사하거나 Git으로 내려받습니다. runs 폴더에는 자료와 결과가 있으므로 배포에서 제외합니다.
3. Codex에서 이 프로젝트 폴더를 엽니다.
4. `node src/cli.ts doctor`를 실행합니다. Claude Code는 --safe-mode 등 필요한 옵션을 지원해야 합니다.
5. `node src/cli.ts run examples/weekly-report.json`으로 가상 자료 보고서를 생성합니다.

추가 npm 패키지 설치 없이 Node.js의 TypeScript 실행 기능을 사용합니다. TypeScript 실행은 정적 타입 검사와 다릅니다. Windows에서는 네이티브 claude.exe, macOS에서는 claude 실행 파일을 PATH에 둡니다. 필요하면 CLAUDE_BIN 환경 변수로 실행 파일의 절대 경로를 지정합니다. 명령 문자열이나 .cmd 래퍼를 넣지 않습니다. macOS에서는 별도 실행 검증이 필요합니다.

doctor는 저장된 로그인 정보 유무를 검사합니다. 실제 토큰이 만료되면 호출 시 401 오류가 발생할 수 있습니다. 이 경우 터미널에서 `claude auth login`으로 다시 로그인한 다음 실패한 실행을 재시도합니다.

## 구조와 사용

- AGENTS.md: ChatGPT의 작업 분배 및 최종 검토 규칙
- src/harness.ts: 의존 관계 실행, 최대 4개 병렬 워커, 시간 제한, 파일 기록, 재시도
- src/cli.ts: 환경 진단, 실행, 상태 조회
- examples/weekly-report.json: 실적/이슈 병렬 분석 → 초안 → 검토
- tests/harness.test.ts: 실제 계정을 사용하지 않는 실행기 검증

```text
ChatGPT/Codex → 작업 계획 JSON → 로컬 하네스
                                  ├─ Claude Code: 실적 분석
                                  └─ Claude Code: 이슈 분석
                                            ↓
                                  Claude Code: 초안 작성
                                            ↓
                                  Claude Code: 근거 검토
                                            ↓
                                  ChatGPT/Codex: 최종 판단
```

```sh
node --test tests/harness.test.ts
node src/cli.ts run examples/weekly-report.json --mock
node src/cli.ts run examples/weekly-report.json --run-dir runs/weekly-01
node src/cli.ts status runs/weekly-01
```

같은 계획과 실행 폴더로 다시 실행하면 성공 작업은 재사용하고 실패·차단 작업만 재시도합니다. 계획을 수정하면 새 실행 폴더를 사용해야 합니다. 재실행은 워커 호출이 추가되므로 Claude 계정 사용량이 발생합니다. 자동 재시도는 하지 않습니다.

실행별 state.json과 plan.json, 워커별 attempt-N/request.json·response.json·result.md를 저장합니다. 모든 작업 성공 시 final.md를 생성합니다. 프로세스 강제 종료로 run.lock이 남으면 PID의 프로세스가 종료되었는지 확인한 뒤 잠금 파일만 제거합니다.

## 첫 버전의 범위

워커는 제공된 텍스트와 선행 결과만 처리합니다. --tools 빈 값과 --safe-mode로 도구와 사용자 커스터마이징을 비활성화하고 권한 우회 옵션은 사용하지 않습니다. 결과 파일은 하네스가 저장합니다. 이는 OS 샌드박스 구현을 의미하지 않습니다.

로컬 설치형이지만 모델 추론은 Claude 서비스에서 이루어지므로 전달한 자료는 모델 서비스로 전송됩니다. 내부 자료 사용은 조직에서 허용한 계정과 정책을 따릅니다.

실행 상태 저장은 로컬 JSON 파일 기반입니다. 성공 결과를 재사용하지만 모델 호출과 디스크 저장 사이의 강제 종료까지 정확히 한 번 실행을 보장하지는 않습니다. 현재 결과 형식은 Markdown이며 Word/PDF 생성, 내부 서비스 커넥터, 정기 실행, 웹 ChatGPT 연결은 후속 범위입니다.

## 참고 문서

- [Claude Code 비대화형 실행](https://code.claude.com/docs/en/headless)
- [Codex 프로젝트 지침](https://learn.chatgpt.com/docs/agent-configuration/agents-md)
