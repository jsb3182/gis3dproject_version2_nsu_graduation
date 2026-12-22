package com.study.domain.member;

import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.server.ResponseStatusException;

public final class WriterGuard {
    private WriterGuard() {}

    public static Long currentId() {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !auth.isAuthenticated() || !(auth.getPrincipal() instanceof MemberDetails member)
                || member.getId() == null) {
            throw new AccessDeniedException("로그인이 필요합니다.");
        }
        return member.getId();
    }

    public static void requireOwner(Long writerId, boolean deleted) {
        if (deleted) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        if (!currentId().equals(writerId)) throw new AccessDeniedException("작성자만 변경할 수 있습니다.");
    }
}
