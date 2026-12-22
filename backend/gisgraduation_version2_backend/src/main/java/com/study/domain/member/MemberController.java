package com.study.domain.member;
//http 샅애 코드 응답 바디를 직접 제어하기 위해 사용
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
//@RestController, @PostMapping, @GetMapping 다양한 어노 태이션 묶기
import java.security.Principal; //스프링 세큐리티에 인증된 사용자의 값만 존재함
//모든 메서드 반환값 json 문자열 그대로 응답
@RestController
@RequestMapping("/api/members")
public class MemberController {
    //의존성 주입하기
    private final MemberService memberService;

    public MemberController(MemberService memberService) {
        this.memberService = memberService;
    }

    /**
     * 회원가입 요청 처리
     */
    @PostMapping("/signup")
    public ResponseEntity<?> signup(@RequestBody MemberRequest params) {
        if (params.getLoginId() == null || !params.getLoginId().matches("[a-zA-Z0-9_.-]{4,20}") ||
                params.getName() == null || params.getName().isBlank() || params.getName().length() > 20 ||
                params.getBirthday() == null || params.getBirthday().isAfter(java.time.LocalDate.now()) ||
                params.getPassword() == null || params.getPassword().isBlank() || params.getPassword().length() < 10 ||
                params.getPassword().getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72 ||
                !("M".equals(params.getGender()) || "F".equals(params.getGender()))) {
            return ResponseEntity.badRequest().body("가입 정보를 확인해주세요.");
        }
        try {
            memberService.saveMember(params);
            return ResponseEntity.ok("회원가입 완료");
        } catch (org.springframework.dao.DataIntegrityViolationException e) {
            return ResponseEntity.badRequest().body("가입 정보를 확인해주세요.");
        }
    }

    public record SessionInfo(Long id, String loginId) {}

    @GetMapping("/session")
    public SessionInfo session(@org.springframework.security.core.annotation.AuthenticationPrincipal MemberDetails user) {
        return user == null ? new SessionInfo(null, null) : new SessionInfo(user.getId(), user.getUsername());
    }

    @GetMapping("/csrf")
    public org.springframework.security.web.csrf.CsrfToken csrf(
            org.springframework.security.web.csrf.CsrfToken token) {
        return token;
    }

    /**
     * 현재 로그인 정보 확인
     */
    //get으로 이제 시큐리티로 인증된 사용자면 Principal 객체를 자동 주입
    @GetMapping("/me")
    public ResponseEntity<?> getMyInfo(Principal principal) {
        if (principal == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body("로그인이 필요합니다.");
        }
        return ResponseEntity.ok(principal.getName());
    }
}