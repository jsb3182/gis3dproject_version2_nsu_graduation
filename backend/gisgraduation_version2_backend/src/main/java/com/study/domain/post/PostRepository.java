package com.study.domain.post;

import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PostRepository extends JpaRepository<Post, Long> {
    List<Post> findAllByDeleteYnFalse();
    List<Post> findAllByWriterId(Long writerId);
    Optional<Post> findByIdAndDeleteYnFalse(Long id);

    Page<Post> findByDeleteYnFalseAndTitleContainingIgnoreCase(String title, Pageable pageable);

    // 같은 글을 여러 명이 조회할 때 수정 내용이나 삭제 상태를 덮어쓰지 않는다.
    @Modifying(clearAutomatically = true)
    @Query("update Post p set p.viewCnt = p.viewCnt + 1 where p.id = :id and p.deleteYn = false")
    int countView(@Param("id") Long id);
}
