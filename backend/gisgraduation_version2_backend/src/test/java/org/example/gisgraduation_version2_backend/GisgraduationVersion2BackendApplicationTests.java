package org.example.gisgraduation_version2_backend;

import com.study.domain.member.MemberDetails;
import com.study.domain.member.WriterGuard;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:security", "spring.datasource.username=sa",
    "spring.datasource.password=", "safety.api.key="
})
@AutoConfigureMockMvc
class GisgraduationVersion2BackendApplicationTests {
    @Autowired MockMvc mvc;

    @AfterEach void reset() { SecurityContextHolder.clearContext(); }

    @Test void csrfAndAuthentication() throws Exception {
        mvc.perform(get("/api/members/csrf")).andExpect(status().isOk()).andExpect(jsonPath("$.token").isNotEmpty());
        mvc.perform(post("/api/posts")).andExpect(status().isForbidden());
        mvc.perform(delete("/api/posts/1").with(csrf())).andExpect(status().isUnauthorized());
        mvc.perform(put("/api/guestbook/1").with(csrf())).andExpect(status().isUnauthorized());
    }

    @Test void publicLimits() throws Exception {
        mvc.perform(get("/api/shelters/near?lat=NaN&lon=127")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/disaster")).andExpect(status().isServiceUnavailable());
    }

    @Test void writerIsBoundToSession() {
        var user = mock(MemberDetails.class);
        when(user.getId()).thenReturn(7L);
        SecurityContextHolder.getContext().setAuthentication(
                UsernamePasswordAuthenticationToken.authenticated(user, null, java.util.List.of()));
        assertDoesNotThrow(() -> WriterGuard.requireOwner(7L, false));
        assertThrows(AccessDeniedException.class, () -> WriterGuard.requireOwner(8L, false));
        assertThrows(ResponseStatusException.class, () -> WriterGuard.requireOwner(7L, true));
    }
}
