package com.study.domain.shelter;

import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/shelters")
public class ShelterApiController {

    private final ShelterService shelterService;

    public ShelterApiController(ShelterService shelterService) {
        this.shelterService = shelterService;
    }

    /**
     * 주변 대피소 조회
     * 예) /api/shelters/near?lat=37.5665&lon=126.9780&km=2&limit=200
     */
    @GetMapping("/near")
    public List<ShelterNearResponse> near(
            @RequestParam double lat,
            @RequestParam double lon,
            @RequestParam(defaultValue = "2") double km,
            @RequestParam(defaultValue = "200") int limit
    ) {
        if (!Double.isFinite(lat) || !Double.isFinite(lon) || !Double.isFinite(km)
                || Math.abs(lat) > 90 || Math.abs(lon) > 180 || km <= 0 || km > 30
                || limit <= 0 || limit > 1000) {
            throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST);
        }
        return shelterService.findNear(lon, lat, km * 1000.0, limit);
    }
}
