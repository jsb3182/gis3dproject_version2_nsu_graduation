package org.example.gisgraduation_version2_backend;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.study.domain.member.MemberRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.context.jdbc.Sql;
import org.springframework.test.web.servlet.MockMvc;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:board;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE",
    "spring.datasource.username=sa", "spring.datasource.password=", "safety.api.key=",
    "spring.jpa.properties.hibernate.default_schema=atlas_spring"
})
@AutoConfigureMockMvc
@Sql("/schema/community.sql")
class CommunityTests {
    @Autowired MockMvc mvc;
    @Autowired MemberRepository members;
    @Autowired ObjectMapper mapper;
    private static final String SECRET = java.util.UUID.randomUUID().toString();
    private static final String BODY = """
            {"title":"입구 안내","content":"지상 출입구는 동쪽입니다.","writerId":9999}
            """;

    private MockHttpSession register(String id) throws Exception {
        String payload = mapper.writeValueAsString(java.util.Map.of("loginId", id, "password", SECRET,
            "name", "테스트", "gender", "F", "birthday", "2000-01-01"));
        mvc.perform(post("/api/members/signup").with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content(payload)).andExpect(status().isOk());
        assertNotEquals(SECRET, members.findByLoginId(id).orElseThrow().getPassword());
        mvc.perform(post("/api/members/signup").with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content(payload)).andExpect(status().isBadRequest());
        mvc.perform(post("/login").with(csrf()).param("loginId", id).param("password", "wrong"))
                .andExpect(status().isUnauthorized());
        return (MockHttpSession) mvc.perform(post("/login").with(csrf()).param("loginId", id).param("password", SECRET))
                .andExpect(status().isNoContent()).andReturn().getRequest().getSession(false);
    }

    @Test void sessionsAndPostOwnership() throws Exception {
        var owner = register("testOwner");
        var other = register("testOther");
        var memberId = members.findByLoginId("testOwner").orElseThrow().getId();
        mvc.perform(get("/api/members/session").session(owner)).andExpect(jsonPath("$.id").value(memberId))
                .andExpect(jsonPath("$.password").doesNotExist());
        var saved = mvc.perform(post("/api/posts").session(owner).with(csrf())
                .contentType(MediaType.APPLICATION_JSON).content(BODY)).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        String url = "/api/posts/" + saved;
        mvc.perform(get(url)).andExpect(status().isOk()).andExpect(jsonPath("$.writerId").value(memberId))
                .andExpect(jsonPath("$.content").value("지상 출입구는 동쪽입니다."))
                .andExpect(jsonPath("$.viewCnt").value(1)).andExpect(jsonPath("$.createdDate").isString());
        mvc.perform(get("/api/posts/page?query=입구")).andExpect(jsonPath("$.items.length()").value(1));
        mvc.perform(get("/api/posts/page?query=unknown")).andExpect(jsonPath("$.items").isEmpty());
        mvc.perform(put(url).session(other).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(BODY))
                .andExpect(status().isForbidden());
        mvc.perform(delete(url).session(other).with(csrf())).andExpect(status().isForbidden());
        mvc.perform(put(url).session(owner).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content(BODY.replace("동쪽", "서쪽"))).andExpect(jsonPath("$.content").value("지상 출입구는 서쪽입니다."));
        mvc.perform(delete(url).session(owner).with(csrf())).andExpect(status().isOk());
        mvc.perform(get(url)).andExpect(status().isNotFound());
        mvc.perform(get("/api/posts/page")).andExpect(jsonPath("$.items").isEmpty());
        mvc.perform(post("/logout").session(owner).with(csrf())).andExpect(status().isNoContent());
        assertTrue(owner.isInvalid());
    }

    @Test void rejectsInvalidInput() throws Exception {
        mvc.perform(post("/api/members/signup").with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("{}")).andExpect(status().isBadRequest());
        mvc.perform(post("/api/posts").session(register("validator")).with(csrf())
                .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\" \",\"content\":\"missing\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/posts/page?page=-1")).andExpect(status().isBadRequest());
    }
}
