package com.h.backend.memory;

import com.h.capabilities.memory.infrastructure.persistence.mapper.LongTermMemoryRecordMapper;
import org.apache.ibatis.annotations.Select;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import java.nio.file.*;
import java.sql.*;
import java.util.*;
import java.util.regex.Pattern;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;

/** Read-only regression against the configured PostgreSQL; no application startup or memory writes. */
@EnabledIfSystemProperty(named="memory.mapper.live",matches="true")
class LongTermMemoryRecordMapperLiveIT {
    @Test void nullableListFiltersHaveTypesInPostgres() throws Exception {
        Path root=Path.of("").toAbsolutePath();if(root.endsWith("backend"))root=root.getParent();
        Properties env=new Properties();try(var reader=Files.newBufferedReader(root.resolve(".env"))){env.load(reader);}
        String sql=String.join(" ",LongTermMemoryRecordMapper.class.getMethod("selectOwnedPage",Long.class,String.class,String.class,Long.class,int.class).getAnnotation(Select.class).value());
        var matcher=Pattern.compile("#\\{(\\w+)\\}").matcher(sql);List<String> parameters=new ArrayList<>();while(matcher.find())parameters.add(matcher.group(1));
        sql=sql.replaceAll("#\\{\\w+\\}","?");
        try(Connection connection=DriverManager.getConnection(env.getProperty("DB_URL"),env.getProperty("DB_USERNAME"),env.getProperty("DB_PASSWORD"))){
            connection.setReadOnly(true);
            for(boolean filtered:List.of(false,true)){
                Map<String,Object> values=new HashMap<>();values.put("userId",Long.MAX_VALUE);values.put("limit",1);
                values.put("scopeKind",filtered?"USER":null);values.put("logicalAgentId",filtered?"harness-agent":null);values.put("cursorId",filtered?Long.MAX_VALUE:null);
                try(PreparedStatement statement=connection.prepareStatement(sql)){
                    for(int i=0;i<parameters.size();i++)statement.setObject(i+1,values.get(parameters.get(i)));
                    assertDoesNotThrow(()->{try(ResultSet results=statement.executeQuery()){results.next();}});
                }
            }
        }
    }
}
