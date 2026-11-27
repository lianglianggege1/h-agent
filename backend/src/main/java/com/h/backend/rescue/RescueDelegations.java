package com.h.backend.rescue;

import org.springframework.stereotype.Component;
import java.util.concurrent.ConcurrentHashMap;

/** Only server-issued, successfully sent delegations can establish worker report provenance. */
@Component
public class RescueDelegations {
    private record Key(String room,String task) {}
    private record Grant(long owner,String worker,long expires) {}
    private final ConcurrentHashMap<Key,Grant> grants=new ConcurrentHashMap<>();
    public void sent(String room,String task,long owner,String worker){
        long now=System.currentTimeMillis();grants.entrySet().removeIf(e->e.getValue().expires()<now);
        if(grants.size()>=4096)return;
        grants.put(new Key(room,task),new Grant(owner,worker,now+3600000));
    }
    public Long owner(String room,String task,String sender){
        if(room==null || task==null || sender==null)return null;
        Grant grant=grants.get(new Key(room,task));
        return grant!=null && grant.worker().equals(sender) && grant.expires()>System.currentTimeMillis()?grant.owner():null;
    }
}
