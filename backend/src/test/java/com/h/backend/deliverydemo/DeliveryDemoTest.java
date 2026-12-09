package com.h.backend.deliverydemo;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class DeliveryDemoTest {
    @Test
    void explainsWhyTheSameManagerConfirmationProducesDifferentOutcomes() {
        var demo = new DeliveryDemo();
        var session = new DeliveryDemo.Session(1L, "chat");

        var results = demo.current(session, null).projects();

        assertThat(results).extracting(DeliveryDemo.Assessment::projectId).containsExactly("A", "B", "C");
        assertThat(results).extracting(DeliveryDemo.Assessment::status)
                .containsExactly("ready", "blocked", "ready");
        assertThat(results.get(0).version()).isEqualTo("xinghe-v1");
        assertThat(results.get(1).version()).isEqualTo("xinghe-v2");
        assertThat(results.get(1).missingRoles()).containsExactly("客户数据负责人");
        assertThat(results.get(1).evidence().quote()).contains("客户数据负责人");
    }
}
