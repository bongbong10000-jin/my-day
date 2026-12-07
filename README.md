# React + TypeScript + Vite

## 계정 복구 배포 설정

- 관리자 권한으로 `supabase login`을 실행한 뒤 `supabase functions deploy account-recovery --project-ref <PROJECT_REF>`로 기존 프로젝트에 배포합니다. 게스트 복구 요청을 받도록 프로젝트의 함수 설정을 사용합니다. 함수는 Supabase가 제공하는 `SUPABASE_URL`과 `SUPABASE_ANON_KEY`만 사용합니다.
- Authentication의 URL Configuration에서 프런트엔드 주소의 `?view=reset-password` 복구 경로와 PKCE가 추가하는 `sb_flow_id` 쿼리를 허용합니다. 복구 링크는 링크를 요청한 브라우저에서 엽니다.
- Authentication의 SMTP 설정에서 사용자 지정 SMTP를 활성화하고 발신 주소, 호스트, 포트, 사용자 이름, 비밀번호를 입력합니다. Magic Link 이메일 템플릿에 `{{ .Token }}`을 표시하고 비밀번호 재설정 템플릿에는 `{{ .ConfirmationURL }}`을 유지합니다.
- Authentication의 Phone 공급자를 활성화하고 SMS 공급자 자격 증명과 발신자를 구성합니다. 예를 들어 Twilio Verify를 사용하면 해당 계정 자격 증명과 Verify Service SID를 Supabase의 Phone 설정에 입력합니다. 자동 휴대폰 확인은 비활성화합니다. 사용자는 이메일 인증 후 가입 시 등록한 번호를 SMS로 확인해 복구용으로 연결합니다.
- Supabase Auth에서 OTP 만료 시간, 최소 재발송 간격, 요청 및 확인 한도를 설정합니다. 화면의 OTP 입력 유효시간은 최대 10분입니다. 휴대폰 연결과 이메일 재설정은 Auth가 요청을 수락한 뒤에만 60초 대기시간을 표시합니다. 공개 인증번호 요청은 계정 존재 여부를 보호하기 위해 동일하게 응답하며, 재발송 제한은 Auth 서버가 적용합니다.
- 발송 문제는 Logs Explorer의 Auth 로그와 `account-recovery` 함수 로그를 확인합니다. 함수 로그는 Auth 오류 코드, 상태, 요청 ID를 기록하며 수신 주소, 전화번호, 인증번호는 기록하지 않습니다.

## 개인정보 수정 배포 설정

- 기존 Supabase 프로젝트에 `20261207000000_verified_profile_phone_changes.sql` 마이그레이션을 적용합니다. 새 전화번호가 Auth에서 인증될 때 기존 `profiles.phone`을 같은 트랜잭션에서 갱신합니다.
- Authentication에서 Phone과 SMS 공급자를 구성하고 자동 휴대폰 확인을 끕니다. 앱은 마이그레이션과 SMS 설정을 확인한 후에만 전화번호 인증 요청을 보냅니다.

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `tsrs` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.
