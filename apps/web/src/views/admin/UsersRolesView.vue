<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>{{ pageTitle }}</h1>
        <p>{{ pageSubtitle }}</p>
      </div>
      <div class="actions">
        <button
          v-if="canManageRoles"
          class="ghost"
          type="button"
          data-testid="btn-open-create-role"
          @click="openCreateRoleDrawer"
        >
          + 新建权限组
        </button>
        <button
          v-if="auth.can('user:manage')"
          class="solid"
          type="button"
          data-testid="btn-open-create-user"
          @click="openCreateDrawer"
        >
          + 开通新账号
        </button>
      </div>
    </div>

    <MetricStrip
      :items="userRoleMetrics"
      :active-key="tab"
      @select="onUserMetricSelect"
    />

    <div class="toolbar-row">
      <div class="sub-tabs">
        <button
          v-if="auth.canAny(['user:read', 'user:manage'])"
          type="button"
          :class="{on: tab === 'users'}"
          @click="tab = 'users'"
        >
          用户账号 ({{ filteredUsers.length }})
        </button>
        <button
          v-if="auth.canAny(['user:read', 'user:manage'])"
          type="button"
          data-testid="tab-roles"
          :class="{on: tab === 'roles'}"
          @click="tab = 'roles'"
        >
          岗位权限矩阵 ({{ roles.length }})
        </button>
        <button
          v-if="auth.can('audit:read')"
          type="button"
          :class="{on: tab === 'audit'}"
          @click="switchToAudit"
        >
          登录与操作审计 ({{ auditLogs.length }})
        </button>
      </div>

      <div v-if="tab === 'users'" class="actions">
        <el-input v-model="userKeyword" placeholder="搜索姓名 / 邮箱 / 机构" clearable style="width: 220px" size="small" />
        <el-select v-if="auth.user?.side === 'desk'" v-model="sideFilter" clearable placeholder="全部业务边" size="small" style="width: 130px">
          <el-option label="买方 Buyer" value="buyer" />
          <el-option label="分销台 Desk" value="desk" />
          <el-option label="发行商 Issuer" value="issuer" />
        </el-select>
      </div>

      <div v-else-if="tab === 'roles' && auth.user?.side === 'desk'" class="actions">
        <el-select v-model="roleSideFilter" clearable placeholder="全部业务边" size="small" style="width: 140px">
          <el-option label="买方 Buyer" value="buyer" />
          <el-option label="分销台 Desk" value="desk" />
          <el-option label="发行商 Issuer" value="issuer" />
        </el-select>
      </div>
    </div>

    <!-- Tab 1: 用户账号 -->
    <div v-if="tab === 'users'" class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>姓名 & 邮箱</th>
            <th>所属机构</th>
            <th>岗位 & 数据范围</th>
            <th>安全状态</th>
            <th>最近登录</th>
            <th>状态</th>
            <th v-if="auth.can('user:manage')">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="u in filteredUsers" :key="u.id">
            <td>
              <strong>{{ u.displayName }}</strong>
              <div class="mono hint">{{ u.email }}</div>
            </td>
            <td>
              <strong>{{ u.orgName }}</strong>
              <div><span class="badge" :class="u.side === 'buyer' ? 'teal' : u.side === 'issuer' ? 'indigo' : 'amber'">{{ u.side.toUpperCase() }}</span></div>
            </td>
            <td>
              <span class="badge">{{ u.roleName }}</span>
              <span v-if="u.linkedEndClientName" class="badge indigo" style="margin-left: 4px">
                绑定客户：{{ u.linkedEndClientName }}
              </span>
              <div class="hint" style="margin-top: 3px">
                范围：{{ scopeLabel(u.dataScope) }}
                <span v-if="u.canViewInternalPrice"> · 可见内部价</span>
              </div>
            </td>
            <td>
              <span class="badge" :class="u.totpEnabled ? 'teal' : ''">
                {{ u.totpEnabled ? '2FA 已开' : '2FA 未开' }}
              </span>
              <span v-if="u.mustChangePassword" class="badge amber" style="margin-left: 4px">待改密</span>
            </td>
            <td class="mono hint">{{ u.lastLoginAt || '从未登录' }}</td>
            <td>
              <span class="badge" :class="u.status === 'active' ? 'teal' : 'danger'">
                {{ u.status === 'active' ? '正常' : '已停用' }}
              </span>
            </td>
            <td v-if="auth.can('user:manage')">
              <div class="actions">
                <button class="ghost btn-sm" type="button" @click="openEdit(u)">编辑岗位</button>
                <button class="ghost btn-sm" type="button" @click="doResetPassword(u)">重置密码</button>
                <button v-if="u.totpEnabled" class="ghost btn-sm" type="button" @click="doReset2fa(u)">重置2FA</button>
                <button
                  v-if="u.id !== auth.user?.id"
                  class="ghost btn-sm"
                  :class="{danger: u.status === 'active'}"
                  type="button"
                  @click="toggleStatus(u)"
                >
                  {{ u.status === 'active' ? '停用' : '启用' }}
                </button>
              </div>
            </td>
          </tr>
          <tr v-if="!filteredUsers.length">
            <td :colspan="auth.can('user:manage') ? 7 : 6" class="empty">暂无匹配的用户数据</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Tab 2: 岗位权限矩阵（支持平台管理员可视化配置与新建） -->
    <div v-else-if="tab === 'roles'" class="list-stack">
      <div v-if="canManageRoles" class="role-tip-bar">
        <span>
          <strong>可视化权限配置已开启</strong>：点击任意岗位的「配置权限」即可按业务模块精细勾选菜单与按钮权限；修改后实时写库并自动令该岗位其他在线账号刷新权限。
        </span>
      </div>

      <div v-for="r in filteredRoles" :key="r.code" class="card-panel role-card" :data-testid="`role-card-${r.code}`">
        <div class="row-top role-card-head">
          <div>
            <div class="role-title-row">
              <strong>{{ r.name }}</strong>
              <span class="mono hint">{{ r.code }}</span>
              <span class="badge" :class="r.isSystem ? '' : 'teal'">{{ r.isSystem ? '内置' : '自定义' }}</span>
              <span class="badge">{{ r.userCount ?? 0 }} 人使用</span>
            </div>
            <div class="hint" style="margin-top: 4px">{{ r.description || '未填写岗位说明' }}</div>
          </div>
          <div class="actions role-card-actions">
            <span class="badge" :class="r.side === 'buyer' ? 'teal' : r.side === 'issuer' ? 'indigo' : 'amber'">
              {{ r.side.toUpperCase() }}
            </span>
            <span class="badge" :class="r.canViewInternalPrice ? 'amber' : 'teal'">
              {{ r.canViewInternalPrice ? '可见内部价/UF' : '仅对客价/无裸价' }}
            </span>
            <span class="badge">默认范围：{{ scopeLabel(r.defaultDataScope) }}</span>
            <template v-if="canManageRoles">
              <button
                class="ghost btn-sm"
                type="button"
                :data-testid="`btn-edit-role-${r.code}`"
                @click="openEditRoleDrawer(r)"
              >
                配置权限
              </button>
              <button
                v-if="r.isSystem"
                class="ghost btn-sm"
                type="button"
                :data-testid="`btn-reset-role-${r.code}`"
                @click="doResetRole(r)"
              >
                恢复默认
              </button>
              <button
                v-else
                class="ghost btn-sm danger"
                type="button"
                :disabled="(r.userCount ?? 0) > 0"
                :title="(r.userCount ?? 0) > 0 ? '请先将该岗位下的用户迁移至其他岗位后再删除' : '删除该自定义权限组'"
                :data-testid="`btn-delete-role-${r.code}`"
                @click="doDeleteRole(r)"
              >
                删除
              </button>
            </template>
          </div>
        </div>

        <div class="role-perm-groups">
          <div v-for="grp in groupedPermissionsForRole(r)" :key="grp.key" class="role-perm-group">
            <span class="role-perm-group-name">{{ grp.label }}</span>
            <div class="chips">
              <span
                v-for="p in grp.items"
                :key="p.key"
                class="chip"
                :title="`${p.key} · ${p.description}`"
              >
                {{ p.label }}
                <small class="mono chip-code">{{ p.key }}</small>
              </span>
            </div>
          </div>
        </div>
      </div>

      <div v-if="!filteredRoles.length" class="card-panel empty">暂无匹配的岗位权限组</div>
    </div>

    <!-- Tab 3: 审计日志 -->
    <div v-else class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>时间</th>
            <th>操作人</th>
            <th>业务边 / 岗位</th>
            <th>动作</th>
            <th>目标</th>
            <th>详情</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="log in auditLogs" :key="log.id">
            <td class="mono hint">{{ log.createdAt }}</td>
            <td class="mono">{{ log.actorEmail || 'anonymous' }}</td>
            <td>{{ log.actorSide }} · {{ log.actorRole || '-' }}</td>
            <td><span class="badge">{{ log.action }}</span></td>
            <td class="mono hint">{{ log.targetType }} / {{ log.targetId }}</td>
            <td>{{ log.detail }}</td>
          </tr>
          <tr v-if="!auditLogs.length">
            <td colspan="6" class="empty">暂无审计记录</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 一次性初始密码展示框 -->
    <div v-if="issuedCredential" class="sheet-backdrop" @click="issuedCredential = null"></div>
    <aside v-if="issuedCredential" class="sheet">
      <h2>一次性初始密码（请立即转交用户）</h2>
      <p class="hint">出于安全考虑，系统不保存明文密码，关闭后将无法再次查看。用户首次登录后必须立即修改密码。</p>
      <div class="cred-box mono">
        <div>邮箱：<strong>{{ issuedCredential.email }}</strong></div>
        <div style="margin-top: 6px">临时密码：<strong data-testid="temp-password">{{ issuedCredential.tempPassword }}</strong></div>
      </div>
      <div class="sheet-actions">
        <span></span>
        <button class="solid" type="button" @click="issuedCredential = null">我已安全记录</button>
      </div>
    </aside>

    <!-- 开通新账号抽屉 -->
    <div v-if="createOpen" class="sheet-backdrop" @click="createOpen = false"></div>
    <aside v-if="createOpen" class="sheet">
      <h2>开通新账号</h2>
      <p class="hint">每人严格绑定单一机构与单一业务边岗位；托管行、终端客户和 IB 不开通登录账号。</p>

      <label class="field" style="margin-top: 12px">
        <span>姓名</span>
        <el-input v-model="createForm.displayName" placeholder="如：David PM" data-testid="input-new-name" />
      </label>

      <label class="field">
        <span>工作邮箱</span>
        <el-input v-model="createForm.email" placeholder="david@institution.com" data-testid="input-new-email" />
      </label>

      <label v-if="auth.user?.side === 'desk'" class="field">
        <span>归属机构</span>
        <el-select v-model="createForm.orgId" style="width: 100%" @change="syncCreateRole">
          <el-option
            v-for="o in loginableOrgs"
            :key="o.id"
            :label="`${o.name} (${o.roleType.toUpperCase()})`"
            :value="o.id"
          />
        </el-select>
      </label>

      <label class="field">
        <span>分配岗位</span>
        <el-select v-model="createForm.roleCode" style="width: 100%" @change="syncCreateScope">
          <el-option v-for="r in createRolesForOrg" :key="r.code" :label="`${r.name} (${r.code})`" :value="r.code" />
        </el-select>
      </label>

      <label class="field">
        <span>数据可见范围</span>
        <el-select v-model="createForm.dataScope" style="width: 100%">
          <el-option
            v-for="sc in availableScopesForCreate"
            :key="sc"
            :label="`${scopeLabel(sc)} (${sc})`"
            :value="sc"
          />
        </el-select>
      </label>

      <label v-if="createForm.roleCode === 'buyer_end_client'" class="field">
        <span>绑定终端客户（自主下单必选）</span>
        <el-select
          v-model="createForm.linkedEndClientId"
          placeholder="请选择该账号对应的唯一终端客户"
          style="width: 100%"
          data-testid="select-create-linked-client"
        >
          <el-option
            v-for="c in endClientsForCreateOrg"
            :key="c.id"
            :label="`${c.name} (${c.riskLevel} · ${c.isPI ? 'PI' : '非PI'})`"
            :value="c.id"
          />
        </el-select>
        <small class="hint">绑定后该账号仅能查看和操作本人账户的询价、订单与存续持仓，禁止代客下单或跨客户访问。</small>
      </label>

      <div class="sheet-actions">
        <button class="ghost" type="button" @click="createOpen = false">取消</button>
        <button class="solid" type="button" data-testid="btn-submit-create-user" @click="submitCreate">
          创建并生成初始密码
        </button>
      </div>
    </aside>

    <!-- 编辑用户岗位抽屉 -->
    <div v-if="editTarget" class="sheet-backdrop" @click="editTarget = null"></div>
    <aside v-if="editTarget" class="sheet">
      <h2>调整岗位与数据范围 · {{ editTarget.displayName }}</h2>
      <p class="hint">修改岗位后系统会自动吊销该账号的旧登录会话，要求其重新登录以生效新权限。</p>

      <label class="field" style="margin-top: 12px">
        <span>岗位</span>
        <el-select v-model="editForm.roleCode" style="width: 100%">
          <el-option
            v-for="r in roles.filter((item) => item.side === editTarget?.side)"
            :key="r.code"
            :label="`${r.name} (${r.code})`"
            :value="r.code"
          />
        </el-select>
      </label>

      <label class="field">
        <span>数据范围</span>
        <el-select v-model="editForm.dataScope" style="width: 100%">
          <el-option
            v-for="sc in ALLOWED_SCOPES_BY_SIDE[editTarget.side]"
            :key="sc"
            :label="`${scopeLabel(sc)} (${sc})`"
            :value="sc"
          />
        </el-select>
      </label>

      <label v-if="editForm.roleCode === 'buyer_end_client'" class="field">
        <span>绑定终端客户（自主下单必选）</span>
        <el-select
          v-model="editForm.linkedEndClientId"
          placeholder="请选择该账号对应的唯一终端客户"
          style="width: 100%"
          data-testid="select-edit-linked-client"
        >
          <el-option
            v-for="c in endClientsForEditOrg"
            :key="c.id"
            :label="`${c.name} (${c.riskLevel} · ${c.isPI ? 'PI' : '非PI'})`"
            :value="c.id"
          />
        </el-select>
      </label>

      <div class="sheet-actions">
        <button class="ghost" type="button" @click="editTarget = null">取消</button>
        <button class="solid" type="button" @click="submitEdit">保存变更</button>
      </div>
    </aside>

    <!-- 新建 / 编辑岗位权限组抽屉 -->
    <div v-if="roleDrawerOpen" class="sheet-backdrop" @click="roleDrawerOpen = false"></div>
    <aside v-if="roleDrawerOpen" class="sheet sheet-wide" data-testid="role-config-drawer">
      <h2>{{ roleDrawerMode === 'create' ? '新建自定义权限组' : `配置岗位权限 · ${roleForm.name || roleForm.code}` }}</h2>
      <p class="hint">
        按业务模块勾选该岗位可见菜单与可执行动作。保存后立即写入数据库，该岗位下其他在线账号的旧会话将被自动吊销以刷新权限。
      </p>

      <div class="role-form-grid">
        <label class="field">
          <span>所属业务边</span>
          <el-select
            v-model="roleForm.side"
            :disabled="roleDrawerMode === 'edit'"
            style="width: 100%"
            data-testid="role-input-side"
            @change="handleRoleSideChange"
          >
            <el-option label="买方 Buyer（EAM / 私行 / 券商 / 家办）" value="buyer" />
            <el-option label="分销台 Desk（平台运营 / 交易 / 财务）" value="desk" />
            <el-option label="发行商 Issuer（出票银行）" value="issuer" />
          </el-select>
        </label>

        <label class="field">
          <span>岗位编码（小写英文与下划线）</span>
          <el-input
            v-model="roleForm.code"
            :disabled="roleDrawerMode === 'edit'"
            placeholder="如：desk_finance_ro"
            data-testid="role-input-code"
          />
        </label>

        <label class="field">
          <span>岗位名称</span>
          <el-input
            v-model="roleForm.name"
            placeholder="如：分销台 · 财务只读"
            data-testid="role-input-name"
          />
        </label>

        <label class="field">
          <span>默认数据范围</span>
          <el-select v-model="roleForm.defaultDataScope" style="width: 100%" data-testid="role-input-scope">
            <el-option
              v-for="sc in ALLOWED_SCOPES_BY_SIDE[roleForm.side]"
              :key="sc"
              :label="`${scopeLabel(sc)} (${sc})`"
              :value="sc"
            />
          </el-select>
        </label>
      </div>

      <label class="field" style="margin-top: 8px">
        <span>岗位说明</span>
        <el-input
          v-model="roleForm.description"
          placeholder="一句话描述该岗位的业务边界与职责"
          data-testid="role-input-desc"
        />
      </label>

      <div class="internal-price-box" :class="{locked: roleForm.side === 'buyer'}">
        <div>
          <strong>内部价 / 裸价 / UF 可见权限</strong>
          <div class="hint">
            <template v-if="roleForm.side === 'buyer'">
              安全红线：买方岗位严禁查看发行商内部裸价、UF 与分销毛利，此开关已强制锁定为关闭。
            </template>
            <template v-else-if="roleForm.side === 'issuer'">
              控制该发行商岗位是否可查看本行回传的裸价字段（竞对报价与分销 UF 始终由服务端隔离）。
            </template>
            <template v-else>
              关闭后服务端将自动屏蔽发行商裸价、UF、分销毛利与 IB 返佣字段（适用于覆盖销售、合规或纯运营岗）。
            </template>
          </div>
        </div>
        <el-switch
          v-model="roleForm.canViewInternalPrice"
          :disabled="roleForm.side === 'buyer'"
          data-testid="role-switch-internal-price"
        />
      </div>

      <div class="perm-matrix-head">
        <div>
          <strong>权限点精细配置</strong>
          <span class="hint" style="margin-left: 8px">
            已选 {{ roleForm.permissions.length }} / {{ sideAvailablePermissions.length }} 项（仅列出 {{ roleForm.side.toUpperCase() }} 业务边允许的权限）
          </span>
        </div>
        <div class="actions">
          <button class="ghost btn-sm" type="button" @click="selectAllSidePermissions">全选</button>
          <button class="ghost btn-sm" type="button" @click="clearSidePermissions">清空</button>
        </div>
      </div>

      <div class="perm-groups-editor">
        <div v-for="grp in editablePermissionGroups" :key="grp.key" class="perm-group-box">
          <div class="perm-group-top">
            <div>
              <strong>{{ grp.label }}</strong>
              <span class="hint" style="margin-left: 6px">
                {{ grp.items.filter((i) => roleForm.permissions.includes(i.key)).length }} / {{ grp.items.length }}
              </span>
            </div>
            <button class="ghost btn-sm" type="button" @click="toggleGroupPermissions(grp.items)">
              {{ isGroupAllSelected(grp.items) ? '取消全选' : '全选本组' }}
            </button>
          </div>

          <div class="perm-check-grid">
            <label
              v-for="item in grp.items"
              :key="item.key"
              class="perm-check-item"
              :class="{
                checked: roleForm.permissions.includes(item.key),
                locked: isLockedPermission(item.key),
              }"
            >
              <input
                type="checkbox"
                :checked="roleForm.permissions.includes(item.key)"
                :disabled="isLockedPermission(item.key)"
                :data-testid="`perm-chk-${item.key}`"
                @change="togglePermission(item.key)"
              />
              <span class="perm-check-body">
                <span class="perm-check-title">
                  <strong>{{ item.label }}</strong>
                  <code class="mono">{{ item.key }}</code>
                  <span v-if="isLockedPermission(item.key)" class="badge amber">防自锁</span>
                </span>
                <span class="hint">{{ item.description }}</span>
              </span>
            </label>
          </div>
        </div>
      </div>

      <div class="sheet-actions">
        <button class="ghost" type="button" @click="roleDrawerOpen = false">取消</button>
        <button
          class="solid"
          type="button"
          :disabled="savingRole"
          data-testid="btn-submit-role"
          @click="submitRoleConfig"
        >
          {{ savingRole ? '保存中…' : roleDrawerMode === 'create' ? '创建权限组' : '保存权限配置' }}
        </button>
      </div>
    </aside>
  </div>
</template>

<script setup lang="ts">
import {computed, onMounted, reactive, ref} from 'vue';
import {ElMessage} from 'element-plus';
import {
  ALLOWED_SCOPES_BY_SIDE,
  DESK_ADMIN_LOCKED_PERMISSIONS,
  getPermissionMeta,
  getPermissionsForSide,
  PERMISSION_GROUPS,
  type AuditLogRecord,
  type DataScope,
  type Permission,
  type PermissionMeta,
  type RoleCode,
  type RoleDef,
  type Side,
  type UserRecord,
} from '@ec-desk/shared';
import {api} from '@/api/client';
import MetricStrip, {type MetricStripItem} from '@/components/MetricStrip.vue';
import {useAuthStore} from '@/stores/auth';
import {useSaasStore} from '@/stores/saas';

const auth = useAuthStore();
const saas = useSaasStore();

const tab = ref<'users' | 'roles' | 'audit'>(
  auth.canAny(['user:read', 'user:manage']) ? 'users' : 'audit',
);
const users = ref<UserRecord[]>([]);

const userRoleMetrics = computed<MetricStripItem[]>(() => [
  {
    key: 'users',
    label: '管辖账号',
    value: users.value.length,
    tone: 'teal',
    hint: `正常启用 ${users.value.filter((u) => u.status === 'active').length} 个（点击切换至用户账号）`,
    clickable: auth.canAny(['user:read', 'user:manage']),
  },
  {
    key: 'totp',
    label: '已开启 2FA',
    value: users.value.filter((u) => u.totpEnabled).length,
    suffix: `/${users.value.length}`,
    tone: 'indigo',
    hint: '已开启 TOTP 双因素认证保护的账号数',
    clickable: false,
  },
  {
    key: 'roles',
    label: '岗位权限组',
    value: roles.value.length,
    tone: 'amber',
    hint: `内置 ${roles.value.filter((r) => r.isSystem).length} · 自定义 ${roles.value.filter((r) => !r.isSystem).length}（点击切换至岗位权限矩阵）`,
    clickable: auth.canAny(['user:read', 'user:manage']),
  },
  {
    key: 'audit',
    label: '近期审计日志',
    value: auditLogs.value.length,
    tone: 'neutral',
    hint: '登录与关键业务操作留痕（点击切换至审计日志）',
    clickable: auth.can('audit:read'),
  },
]);

function onUserMetricSelect(key: string) {
  if (key === 'users' || key === 'roles' || key === 'audit') {
    tab.value = key;
  }
}
const roles = ref<RoleDef[]>([]);
const auditLogs = ref<AuditLogRecord[]>([]);
const userKeyword = ref('');
const sideFilter = ref('');
const roleSideFilter = ref('');

const canManageRoles = computed(() => auth.user?.side === 'desk' && auth.can('user:manage'));

const createOpen = ref(false);
const issuedCredential = ref<{email: string; tempPassword: string} | null>(null);
const createForm = reactive({
  displayName: '',
  email: '',
  orgId: '',
  roleCode: '' as RoleCode,
  dataScope: 'self' as DataScope,
  coveredOrgIds: [] as string[],
  linkedEndClientId: '',
});

const editTarget = ref<UserRecord | null>(null);
const editForm = reactive({
  roleCode: '' as RoleCode,
  dataScope: 'org' as DataScope,
  coveredOrgIds: [] as string[],
  linkedEndClientId: '',
});

const endClientsForCreateOrg = computed(() =>
  saas.endClients.filter((c) => !createForm.orgId || c.buyerOrgId === createForm.orgId),
);

const endClientsForEditOrg = computed(() =>
  saas.endClients.filter((c) => !editTarget.value?.orgId || c.buyerOrgId === editTarget.value.orgId),
);

// 岗位权限组可视化配置抽屉状态
const roleDrawerOpen = ref(false);
const roleDrawerMode = ref<'create' | 'edit'>('edit');
const savingRole = ref(false);
const roleForm = reactive({
  code: '',
  side: 'desk' as Side,
  name: '',
  description: '',
  permissions: [] as Permission[],
  canViewInternalPrice: false,
  defaultDataScope: 'all' as DataScope,
});

const pageTitle = computed(() => {
  if (auth.user?.side === 'desk') return '全平台用户、岗位权限与审计日志';
  return `本机构用户与岗位管理（${auth.user?.orgName || ''}）`;
});

const pageSubtitle = computed(() => {
  if (auth.user?.side === 'desk') {
    return '平台管理员可为三边机构开通账号、可视化配置岗位权限组、自定义权限模板、强制下线及追溯操作审计日志。';
  }
  return '机构管理员仅可管理本机构下属账号与岗位，不可跨机构操作，也不可修改全平台岗位权限模板。';
});

const filteredUsers = computed(() => {
  const kw = userKeyword.value.trim().toLowerCase();
  return users.value.filter((u) => {
    if (sideFilter.value && u.side !== sideFilter.value) return false;
    if (!kw) return true;
    return `${u.displayName} ${u.email} ${u.orgName} ${u.roleName}`.toLowerCase().includes(kw);
  });
});

const filteredRoles = computed(() => {
  if (!roleSideFilter.value) return roles.value;
  return roles.value.filter((r) => r.side === roleSideFilter.value);
});

const loginableOrgs = computed(() =>
  saas.orgs.filter((o) => o.roleType === 'buyer' || o.roleType === 'desk' || o.roleType === 'issuer'),
);

const createRolesForOrg = computed(() => {
  const org = loginableOrgs.value.find((o) => o.id === createForm.orgId);
  const side = org?.roleType || auth.user?.side;
  return roles.value.filter((r) => r.side === side);
});

const availableScopesForCreate = computed<DataScope[]>(() => {
  const org = loginableOrgs.value.find((o) => o.id === createForm.orgId);
  const side = (org?.roleType || auth.user?.side || 'buyer') as Side;
  return ALLOWED_SCOPES_BY_SIDE[side] || ['self', 'org'];
});

const sideAvailablePermissions = computed<PermissionMeta[]>(() => getPermissionsForSide(roleForm.side));

const editablePermissionGroups = computed(() =>
  PERMISSION_GROUPS.map((g) => ({
    ...g,
    items: sideAvailablePermissions.value.filter((p) => p.group === g.key),
  })).filter((g) => g.items.length > 0),
);

function scopeLabel(scope: DataScope) {
  return {self: '仅本人客户', covered_orgs: '覆盖买方机构', org: '本机构全量', all: '全平台'}[scope];
}

function groupedPermissionsForRole(role: RoleDef) {
  const set = new Set(role.permissions);
  return PERMISSION_GROUPS.map((g) => ({
    ...g,
    items: role.permissions
      .map((k) => getPermissionMeta(k))
      .filter((m): m is PermissionMeta => Boolean(m && m.group === g.key && set.has(m.key))),
  })).filter((g) => g.items.length > 0);
}

function isLockedPermission(perm: Permission) {
  return roleDrawerMode.value === 'edit' && roleForm.code === 'desk_admin' && DESK_ADMIN_LOCKED_PERMISSIONS.includes(perm);
}

function togglePermission(perm: Permission) {
  if (isLockedPermission(perm)) return;
  const idx = roleForm.permissions.indexOf(perm);
  if (idx >= 0) {
    roleForm.permissions.splice(idx, 1);
  } else {
    roleForm.permissions.push(perm);
  }
}

function isGroupAllSelected(items: PermissionMeta[]) {
  return items.every((i) => roleForm.permissions.includes(i.key));
}

function toggleGroupPermissions(items: PermissionMeta[]) {
  const allSelected = isGroupAllSelected(items);
  if (allSelected) {
    const removable = new Set(items.filter((i) => !isLockedPermission(i.key)).map((i) => i.key));
    roleForm.permissions = roleForm.permissions.filter((p) => !removable.has(p));
  } else {
    for (const item of items) {
      if (!roleForm.permissions.includes(item.key)) {
        roleForm.permissions.push(item.key);
      }
    }
  }
}

function selectAllSidePermissions() {
  roleForm.permissions = sideAvailablePermissions.value.map((p) => p.key);
}

function clearSidePermissions() {
  if (roleDrawerMode.value === 'edit' && roleForm.code === 'desk_admin') {
    roleForm.permissions = [...DESK_ADMIN_LOCKED_PERMISSIONS];
    return;
  }
  roleForm.permissions = [];
}

function handleRoleSideChange() {
  const allowedKeys = new Set(getPermissionsForSide(roleForm.side).map((p) => p.key));
  roleForm.permissions = roleForm.permissions.filter((p) => allowedKeys.has(p));
  const scopes = ALLOWED_SCOPES_BY_SIDE[roleForm.side];
  if (!scopes.includes(roleForm.defaultDataScope)) {
    roleForm.defaultDataScope = scopes[0];
  }
  if (roleForm.side === 'buyer') {
    roleForm.canViewInternalPrice = false;
  }
}

function openCreateRoleDrawer() {
  roleDrawerMode.value = 'create';
  roleForm.code = '';
  roleForm.side = (roleSideFilter.value as Side) || 'desk';
  roleForm.name = '';
  roleForm.description = '';
  roleForm.permissions = ['order:read'];
  roleForm.canViewInternalPrice = roleForm.side !== 'buyer';
  roleForm.defaultDataScope = ALLOWED_SCOPES_BY_SIDE[roleForm.side][ALLOWED_SCOPES_BY_SIDE[roleForm.side].length - 1];
  handleRoleSideChange();
  roleDrawerOpen.value = true;
}

function openEditRoleDrawer(r: RoleDef) {
  roleDrawerMode.value = 'edit';
  roleForm.code = r.code;
  roleForm.side = r.side;
  roleForm.name = r.name;
  roleForm.description = r.description;
  roleForm.permissions = [...r.permissions];
  roleForm.canViewInternalPrice = r.canViewInternalPrice;
  roleForm.defaultDataScope = r.defaultDataScope;
  roleDrawerOpen.value = true;
}

async function submitRoleConfig() {
  savingRole.value = true;
  try {
    if (roleDrawerMode.value === 'create') {
      await api.createRole({
        code: roleForm.code,
        side: roleForm.side,
        name: roleForm.name,
        description: roleForm.description,
        permissions: [...roleForm.permissions],
        canViewInternalPrice: roleForm.side === 'buyer' ? false : roleForm.canViewInternalPrice,
        defaultDataScope: roleForm.defaultDataScope,
      });
      ElMessage.success(`已创建自定义权限组「${roleForm.name}」`);
    } else {
      await api.updateRole(roleForm.code, {
        name: roleForm.name,
        description: roleForm.description,
        permissions: [...roleForm.permissions],
        canViewInternalPrice: roleForm.side === 'buyer' ? false : roleForm.canViewInternalPrice,
        defaultDataScope: roleForm.defaultDataScope,
      });
      ElMessage.success(`已保存岗位「${roleForm.name}」的权限配置`);
    }
    roleDrawerOpen.value = false;
    await loadData();
    if (auth.user?.roleCode === roleForm.code) {
      await saas.bootstrap();
    }
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存权限组失败');
  } finally {
    savingRole.value = false;
  }
}

async function doResetRole(r: RoleDef) {
  try {
    await api.resetRole(r.code);
    await loadData();
    if (auth.user?.roleCode === r.code) {
      await saas.bootstrap();
    }
    ElMessage.success(`已恢复内置岗位「${r.name}」默认权限`);
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '恢复默认失败');
  }
}

async function doDeleteRole(r: RoleDef) {
  try {
    await api.deleteRole(r.code);
    await loadData();
    ElMessage.success(`已删除自定义权限组「${r.name}」`);
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '删除失败');
  }
}

async function loadData() {
  const tasks: Promise<unknown>[] = [];
  if (auth.canAny(['user:read', 'user:manage'])) {
    tasks.push(
      api.listUsers().then((list) => {
        users.value = list;
      }),
      api.listRoles().then((list) => {
        roles.value = list;
      }),
    );
  }
  if (auth.can('audit:read')) {
    tasks.push(
      api.listAuditLogs(100).then((res) => {
        auditLogs.value = res.items;
      }),
    );
  }
  await Promise.all(tasks);
}

async function switchToAudit() {
  tab.value = 'audit';
  if (auth.can('audit:read')) {
    auditLogs.value = (await api.listAuditLogs(100)).items;
  }
}

function syncCreateScope() {
  const matched = createRolesForOrg.value.find((r) => r.code === createForm.roleCode);
  if (matched) createForm.dataScope = matched.defaultDataScope;
}

function syncCreateRole() {
  const preferred =
    createRolesForOrg.value.find((r) => r.code === 'buyer_advisor') || createRolesForOrg.value[0];
  if (preferred) {
    createForm.roleCode = preferred.code;
    createForm.dataScope = preferred.defaultDataScope;
  }
}

function openCreateDrawer() {
  createForm.displayName = '';
  createForm.email = '';
  createForm.orgId = auth.user?.orgId || loginableOrgs.value[0]?.id || '';
  createForm.coveredOrgIds = [];
  createForm.linkedEndClientId = '';
  syncCreateRole();
  createOpen.value = true;
}

async function submitCreate() {
  if (createForm.roleCode === 'buyer_end_client' && !createForm.linkedEndClientId) {
    ElMessage.warning('终端客户自主下单账号必须绑定唯一终端客户');
    return;
  }
  try {
    const res = await api.createUser({
      displayName: createForm.displayName,
      email: createForm.email,
      orgId: createForm.orgId,
      roleCode: createForm.roleCode,
      dataScope: createForm.dataScope,
      coveredOrgIds: createForm.coveredOrgIds,
      linkedEndClientId: createForm.roleCode === 'buyer_end_client' ? createForm.linkedEndClientId : undefined,
    });
    createOpen.value = false;
    issuedCredential.value = {email: res.user.email, tempPassword: res.tempPassword};
    await loadData();
    ElMessage.success(`已为 ${res.user.displayName} 开通账号`);
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '开户失败');
  }
}

function openEdit(u: UserRecord) {
  editTarget.value = u;
  editForm.roleCode = u.roleCode;
  editForm.dataScope = u.dataScope;
  editForm.coveredOrgIds = [...(u.coveredOrgIds || [])];
  editForm.linkedEndClientId = u.linkedEndClientId || '';
}

async function submitEdit() {
  if (!editTarget.value) return;
  if (editForm.roleCode === 'buyer_end_client' && !editForm.linkedEndClientId) {
    ElMessage.warning('终端客户自主下单账号必须绑定唯一终端客户');
    return;
  }
  try {
    await api.updateUser(editTarget.value.id, {
      roleCode: editForm.roleCode,
      dataScope: editForm.dataScope,
      coveredOrgIds: editForm.coveredOrgIds,
      linkedEndClientId: editForm.roleCode === 'buyer_end_client' ? editForm.linkedEndClientId : null,
    });
    editTarget.value = null;
    await loadData();
    ElMessage.success('岗位已更新并吊销旧会话');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '更新失败');
  }
}

async function toggleStatus(u: UserRecord) {
  try {
    const next = u.status === 'active' ? 'disabled' : 'active';
    await api.updateUser(u.id, {status: next});
    await loadData();
    ElMessage.success(next === 'disabled' ? '已停用该账号并秒级踢下线' : '已重新启用该账号');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '操作失败');
  }
}

async function doResetPassword(u: UserRecord) {
  try {
    const res = await api.resetUserPassword(u.id);
    issuedCredential.value = {email: u.email, tempPassword: res.tempPassword};
    await loadData();
    ElMessage.success('已重置临时密码并强制下线');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '重置失败');
  }
}

async function doReset2fa(u: UserRecord) {
  try {
    await api.resetUserTotp(u.id);
    await loadData();
    ElMessage.success('已重置该用户的 2FA 绑定');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '重置失败');
  }
}

onMounted(() => {
  loadData().catch((err) => {
    ElMessage.error(err instanceof Error ? err.message : '加载用户数据失败');
  });
});
</script>

<style scoped>
.cred-box {
  margin-top: 14px;
  padding: 14px;
  border-radius: 10px;
  background: var(--code-bg);
  color: var(--code-ink);
  font-size: 13.5px;
}

.role-tip-bar {
  padding: 10px 14px;
  border-radius: 10px;
  background: var(--teal-soft);
  border: 1px solid var(--teal);
  font-size: 13px;
  color: var(--ink);
}

.role-card-head {
  gap: 12px;
  flex-wrap: wrap;
}

.role-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.role-card-actions {
  flex-wrap: wrap;
}

.role-perm-groups {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.role-perm-group {
  display: grid;
  grid-template-columns: 150px 1fr;
  gap: 10px;
  align-items: start;
}

.role-perm-group-name {
  font-size: 12px;
  font-weight: 600;
  color: var(--muted);
  padding-top: 4px;
}

.chip-code {
  margin-left: 4px;
  font-size: 10.5px;
  color: var(--muted);
}

.sheet.sheet-wide {
  width: min(700px, 96vw);
  max-width: 96vw;
}

.role-form-grid {
  margin-top: 12px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px 12px;
}

.internal-price-box {
  margin-top: 12px;
  padding: 12px 14px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--surface-2);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}

.internal-price-box.locked {
  border-color: var(--amber);
}

.perm-matrix-head {
  margin-top: 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.perm-groups-editor {
  margin-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.perm-group-box {
  padding: 12px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--card);
}

.perm-group-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}

.perm-check-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.perm-check-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--surface-2);
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}

.perm-check-item.checked {
  border-color: var(--teal);
  background: var(--teal-soft);
}

.perm-check-item.locked {
  opacity: 0.85;
  cursor: not-allowed;
}

.perm-check-item input[type='checkbox'] {
  margin-top: 3px;
  accent-color: var(--teal);
  cursor: pointer;
}

.perm-check-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.perm-check-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 13px;
}

.perm-check-title code {
  font-size: 11px;
  color: var(--muted);
}

@media (max-width: 720px) {
  .role-perm-group,
  .role-form-grid,
  .perm-check-grid {
    grid-template-columns: 1fr;
  }
}
</style>
