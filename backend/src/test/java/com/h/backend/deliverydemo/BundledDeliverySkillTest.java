package com.h.backend.deliverydemo;

import com.h.capabilities.skill.domain.tar.DeterministicSkillTarBuilder;
import com.h.capabilities.skill.domain.tar.SkillTarReader;
import com.h.capabilities.skill.infrastructure.artifact.BundledSystemSkillArtifacts;
import com.h.capabilities.skill.infrastructure.config.SkillPlatformProperties;
import com.h.capabilities.skill.infrastructure.validation.SkillContentValidator;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.bind.Bindable;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.context.properties.source.ConfigurationPropertySources;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.io.UrlResource;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;

class BundledDeliverySkillTest {
    @Test
    void shippedSkillValidatesAndRequiresTheDeliveryToolSet() throws Exception {
        var main = DeliveryDemo.class.getProtectionDomain().getCodeSource().getLocation().toURI();
        var yaml = new YamlPropertySourceLoader().load("application", new UrlResource(main.resolve("application.yml")));
        var skill = new Binder(ConfigurationPropertySources.from(yaml))
                .bind("skill-platform.system-skills", Bindable.listOf(SkillPlatformProperties.SystemSkill.class))
                .get().stream().filter(item -> "h-agent-delivery-demo".equals(item.getKey())).findFirst().orElseThrow();
        assertThat(skill.isEnabled() && skill.isBundled()).isTrue();
        assertThat(skill.getRequiredTools()).containsExactlyInAnyOrderElementsOf(DeliveryDemoToolProvider.TOOL_NAMES);

        var json = JsonMapper.builder().build();
        var artifacts = new BundledSystemSkillArtifacts(
                new SkillContentValidator(new SkillContentValidator.Quotas(20, 1048576, 10485760, 200, 8)),
                new DeterministicSkillTarBuilder(json), new SkillTarReader(json));
        var instructions = artifacts.open(skill.getKey()).files().requireText("SKILL.md");
        assertThat(instructions).contains(DeliveryDemoToolProvider.TOOL_NAMES.toArray(String[]::new));
    }
}
